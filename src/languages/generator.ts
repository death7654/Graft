import {lowerAssignments} from './lowering';
import type { CodeLine, CustomBlockDef, Expr, LanguageConfigJSON, Stmt, VarType } from '../types';
import { exprsOf, walkExpr, walkStmts } from '../types/ast';
import {renderRows} from './nestedArray';

type Fn = Extract<Stmt, { kind: 'function' }>;
const signature=(fn:Fn)=>fn.name+'/'+fn.params.length;

type Vars = Record<string, string>;
/** Only known placeholders are replaced, so literal braces such as Rust's "{}" survive. */
const fill = (t: string, m: Vars) => t.replace(/\{(\w+)\}/g, (s, k: string) => (k in m ? m[k] : s));
const PREC: Record<string, number> = { or: 1, and: 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
export const DEFAULT_ITER = ['i', 'j', 'k', 'l', 'm', 'n'];
const NAME_ARGS = ['field', 'name', 'number', 'dropdown', 'code'];

export const commentPrefix = (l: LanguageConfigJSON) => l.highlight?.lineComment ?? (l.syntaxHighlightMode === 'python' ? '#' : '//');

interface VarInfo { type: VarType; mixed: boolean; firstBinder: string; firstTop: boolean; binders: Set<string> }
const definitions = new WeakMap<LanguageConfigJSON,Map<string,CustomBlockDef>>();
export function ownDef(l:LanguageConfigJSON,block:string) {
  let map=definitions.get(l);
  if (!map) {
    map=new Map(l.customBlocks?.map(d=>[d.id,d]));
    definitions.set(l,map);
  }
  const dot=block.indexOf('.');
  const def=map.get(block.slice(dot+1));
  return def?.portable || block.slice(0,dot)===l.id ? def : undefined;
}
const fieldVal = (def: CustomBlockDef, fields: Record<string, string>, n: string) => fields[n] ?? String(def.args?.find((a) => a.name === n)?.default ?? '');

/** Regenerates code from the language-neutral program; the block program is never touched on hot-swap. */
export function generate(prog: Stmt[], l: LanguageConfigJSON, opts: { externs?: Stmt[]; callers?: Stmt[]; argumentsByName?: Map<string, Expr[]>; module?: boolean;hasMain?:boolean;namespaceDeclarations?:CodeLine[] } = {}): { lines: CodeLine[]; warnings: string[] } {
  prog=lowerAssignments(prog,l.id);
  const native=prog.filter(s=>s.kind==='custom'&&s.block===l.id+'.native_unit');
  const mixedConstants=native.length>0&&native.length<prog.length&&l.id==='typescript'&&
    l.syntax?.templateReader&&prog.every(s=>s.kind==='set'&&s.sourceScope==='file'||
      s.kind==='custom'&&s.block==='typescript.native_unit');
  if(native.length&&native.length===prog.length&&l.syntax?.templateReader){
    const lines:CodeLine[]=[];
    for(const s of native)if(s.kind==='custom'){
      for(const text of (s.fields.code??'').split('\u23ce'))lines.push({text,blockId:s.id});
    }
    return {lines,warnings:['Native source blocks require the original language runtime. The simulator skips them.']};
  }
  const lines: CodeLine[] = []; const warnings: string[] = []; const seen = new Set<string>();
  const warn = (m: string) => { if (!seen.has(m)) { seen.add(m); warnings.push(m); } };
  if(native.length)warn('Native source and generated blocks are mixed. Review the program structure before running.');
  const T = l.typing; const strict = !!T?.strict; const always = /^\(.*\)$/.test(l.binary.trim());
  let vars = new Map<string, VarInfo>(); const retTypes = new Map<string, VarType>(); const imports = new Set<string>();
  const cmt = commentPrefix(l);

  /* ---- type inference (flow-insensitive, in program order) ---- */
  const typeOf = (e: Expr): VarType => {
    switch (e.k) {
      case 'str': return 'str';
      case 'num': return Number.isInteger(e.v) ? 'int' : 'float';
      case 'call': return retTypes.get(e.name+'/'+e.args.length) ?? 'int';
      case 'var': { const t = vars.get(e.n)?.type; return t === 'list' ? 'int' : t ?? 'int'; }
      case 'idx': { const b = e.a.k === 'var' ? vars.get(e.a.n)?.type : typeOf(e.a); return b === 'str' ? 'str' : 'int'; }
      case 'bin': return e.op === '+' && (typeOf(e.a) === 'str' || typeOf(e.b) === 'str') ? 'str' : ['+', '-', '*', '/', '%'].includes(e.op) && (typeOf(e.a) === 'float' || typeOf(e.b) === 'float') ? 'float' : 'int';
      case 'custom': return ownDef(l, e.block)?.valueType ?? 'int';
      default: return 'int';
    }
  };
  const bind = (name: string, type: VarType, binder: string, depth: number) => {
    const v = vars.get(name);
    if (!v) { vars.set(name, { type, mixed: false, firstBinder: binder, firstTop: binder === 'set' && depth === 0, binders: new Set([binder]) }); return; }
    v.binders.add(binder);
    if ((v.type === 'int' && type === 'float') || (v.type === 'float' && type === 'int')) { v.type = 'float'; return; }
    if (v.type !== type) { v.mixed = true; if (strict) warn(`"${name}" holds both ${v.type === 'str' ? 'text' : v.type === 'list' ? 'a list' : 'numbers'} and ${type === 'str' ? 'text' : type === 'list' ? 'a list' : 'numbers'}, but ${l.name} needs one type per variable`); }
  };
  const nested=new WeakSet<VarInfo>();
  const need = (def: CustomBlockDef | undefined) => def?.needs?.forEach((n) => { imports.add(n); });
  const visit = (s: Stmt, depth: number) => {
    switch (s.kind) {
      case 'set': bind(s.name, typeOf(s.value), 'set', depth); break;
      case 'change': bind(s.name, vars.get(s.name)?.type ?? 'int', 'change', depth); break;
      case 'push': bind(s.name, 'list', 'push', depth); if (strict && typeOf(s.value) === 'str') warn(`Lists of text are not supported in ${l.name}; "${s.name}" can only hold numbers`); break;
      case 'for': bind(s.name, 'int', 'for', depth); break;
      case 'custom': { const d = ownDef(l, s.block); need(d); if (d?.import) { const x = fill(d.code.open, { lib: fieldVal(d, s.fields, 'lib') }); imports.add(x); } d?.defines?.forEach((x) => { const n = fieldVal(d, s.fields, x.arg); if (n) bind(n, x.type, d.declares ? 'declare' : 'custom', depth); }); break; }
    }
    if(s.kind==='custom'&&ownDef(l,s.block)?.sim==='list_nested'){
      const info=vars.get(s.fields.name);
      if(info)nested.add(info);
    }
    exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'custom') need(ownDef(l, x.block)); }));
  };
  /* Each function has its own variables, so declarations land inside it. */
  const scopes = new Map<Fn, Map<string, VarInfo>>();
  const globals = vars;
  const known = [...(opts.externs ?? []), ...prog];
  for (const f of known.filter((s): s is Fn => s.kind === 'function')) {
    vars = new Map(f.params.map((p) => [p, { type: 'int' as VarType, mixed: false, firstBinder: 'param', firstTop: false, binders: new Set(['param']) }]));
    scopes.set(f, vars);
    walkStmts(f.body, visit);
    walkStmts(f.body, (s) => { if (s.kind === 'return' && s.value && !retTypes.has(signature(f))) retTypes.set(signature(f), typeOf(s.value)); });
  }
  vars = globals;
  walkStmts(prog.filter((s) => s.kind !== 'function'), visit);
  const fns = known.filter((s): s is Fn => s.kind === 'function');
  /* Parameter types come from the calls made by the main program. */
  const paramTypes = new Map<string, VarType[]>();
  const noteCall = (name: string, args: Expr[]) => { const key=name+'/'+args.length; if (!paramTypes.has(key)) paramTypes.set(key, args.map(typeOf)); };
  if (opts.argumentsByName) {
    for (const fn of fns) {
      const args = opts.argumentsByName.get(signature(fn))??opts.argumentsByName.get(fn.name);
      if (args) noteCall(fn.name, args);
    }
  } else walkStmts(opts.callers ?? prog.filter((s) => s.kind !== 'function'), (s) => {
    if (s.kind === 'invoke') noteCall(s.name, s.args);
    exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'call') noteCall(x.name, x.args); }));
  });
  /* A name a function uses but never sets itself is the program-level variable. */
  const shared = new Set<string>(); const writes = new Map<string, Set<string>>();
  for (const f of fns) {
    const scope = scopes.get(f)!; const own = new Set(f.params); const used = new Set(scope.keys()); const w = new Set<string>();
    f.params.forEach((p, i) => { const v = scope.get(p)!; v.type = paramTypes.get(signature(f))?.[i] ?? v.type; });
    walkStmts(f.body, (s) => {
      if (s.kind === 'set' || s.kind === 'for') own.add(s.name);
      if (s.kind === 'change') w.add(s.name);
      exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'var') used.add(x.n); }));
    });
    used.forEach((n) => { const g = globals.get(n); if (g && !own.has(n)) { shared.add(n); scope.set(n, { ...g, firstBinder: 'global' }); } });
    writes.set(signature(f), new Set([...w].filter((n) => shared.has(n))));
    vars = scope; retTypes.delete(signature(f));
    walkStmts(f.body, (s) => { if (s.kind === 'return' && s.value && !retTypes.has(signature(f))) retTypes.set(signature(f), typeOf(s.value)); });
    vars = globals;
  }

  /* ---- expressions ---- */
  const lenOf = (a: Expr, name: string) => { const t = a.k === 'var' ? vars.get(a.n)?.type : typeOf(a); return fill(t === 'str' && T?.lenStr ? T.lenStr : l.len ?? 'len({a})', { a: name }); };
  const BOOL_OPS = ['<', '>', '<=', '>=', '==', '!=', 'and', 'or'];
  const isBool = (e: Expr) => e.k === 'not' || (e.k === 'bin' && BOOL_OPS.includes(e.op));
  /** Expression written where its value is stored or shown: booleans become 0/1 in languages that would show True/true. */
  const sink = (e: Expr): string => { const t = ex(e); return l.boolToInt && isBool(e) ? fill(l.boolToInt, { a: t }) : t; };
  /** Operand of an arithmetic/comparison operator: strict languages refuse to mix a bool with a number. */
  const arg = (e: Expr, op: string, p: number, right: boolean) => ((strict || l.id === 'ruby' || l.id === 'lua') && l.boolToInt && op !== 'and' && op !== 'or' && isBool(e) ? fill(l.boolToInt, { a: ex(e) }) : ex(e, p, right));
  const operand = (e: Expr): string => (e.k === 'var' ? e.n : ex(e, 99));
  const ex = (e: Expr, P = 0, right = false): string => {
    switch (e.k) {
      case 'num': return String(e.v);
      case 'str': return JSON.stringify(e.v);
      case 'var': return vars.get(e.n)?.type === 'list' ? lenOf(e, e.n) : e.n; // simulator reads a list variable as its length
      case 'not': { const t = l.not ?? '!{a}'; const s = fill(t, { a: ex(e.a, 99) }); return P >= 3 && P !== 99 && /^[A-Za-z]/.test(t) ? `(${s})` : s; }
      case 'len': {
        let root=e.a;
        while(root.k==='idx')root=root.a;
        const value=operand(e.a);
        if(l.id==='c'&&root.k==='var'&&nested.has(vars.get(root.n)!))
          return '(int)(sizeof('+value+') / sizeof('+value+'[0]))';
        return lenOf(e.a,value);
      }
      case 'idx': {
        const base = l.indexBase ?? 0; const at: Expr = !base ? e.b : e.b.k === 'num' ? { k: 'num', v: e.b.v + base } : { k: 'bin', op: '+', a: e.b, b: { k: 'num', v: base } };
        let root=e.a;
        if(l.id==='r'){
          while(root.k==='idx')root=root.a;
          if(root.k==='var'&&nested.has(vars.get(root.n)!))return operand(e.a)+'[['+ex(at)+']]';
        }
        return fill(l.idx ?? '{a}[{b}]', { a: operand(e.a), b: ex(at) });
      }
      case 'call': return `${e.name}(${e.args.map((a) => ex(a)).join(', ')})`;
      case 'custom': {
        const d = ownDef(l, e.block); if (!d) { warn(`Block "${e.block}" is not available in ${l.name}`); return '0'; }
        const map=argMap(d,e.fields,e.inputs);
        const text = fill(d.code.open,map);
        return P > 0 && !/^[\w.:]+\(.*\)$/.test(text) ? `(${text})` : text;
      }
      case 'bin': {
        const ta = typeOf(e.a), tb = typeOf(e.b); const p = PREC[e.op] ?? 5;
        if (ta === 'str' || tb === 'str') {
          if (e.op === '+') { if (strict && ta !== tb) warn(`Joining text and numbers with + does not work in ${l.name}`); else if (T?.strConcat === false) warn(`${l.name} cannot join text with +`); }
          else if (e.op === '==' || e.op === '!=') { const t = e.op === '==' ? T?.strEq : T?.strNe; if (t && ta === tb) { const s = fill(t, { a: ex(e.a), b: ex(e.b) }); return P >= 3 ? `(${s})` : s; } }
          else if (strict && p === 4) warn(`Comparing text with ${e.op} is not supported in ${l.name}`);
        }
        const o = ta === 'float' || tb === 'float' ? undefined : l.opTemplates?.[e.op];
        if (o) return fill(o, { a: arg(e.a, e.op, p, false), b: arg(e.b, e.op, p, true) });
        const operator = l.id==='r' && e.op==='/' && (ta==='float'||tb==='float') ? '/' : l.ops?.[e.op] ?? e.op;
        const text = fill(l.binary, { a: arg(e.a, e.op, p, false), b: arg(e.b, e.op, p, true), op: operator });
        if (always) return text;
        return p < P || (p === P && (right || p === 3 || p === 4)) ? `(${text})` : text;
      }
    }
  };
  const argMap = (d: CustomBlockDef, fields: Record<string, string>, inputs: Record<string, Expr>): Vars => {
    const m: Vars = {};
    for (const a of d.args ?? []) {
      if (NAME_ARGS.includes(a.kind)) m[a.name] = a.kind === 'code' ? fieldVal(d, fields, a.name).replace(/⏎/g, '\n') : fieldVal(d, fields, a.name);
      else if (a.kind === 'input') {
        const input=inputs[a.name]??{k:'num',v:Number(a.default??0)||0};
        const vector=d.sim&&['frame','column_assign','factor','summary','plot','aggregate'].includes(d.sim);
        m[a.name]=vector&&input.k==='var'?input.n:ex(input);
      }
    }
    return m;
  };

  if(mixedConstants){
    for(const s of prog){
      if(s.kind==='set')lines.push({text:'const '+s.name+' = '+sink(s.value)+';',blockId:s.id});
      else if(s.kind==='custom'){
        for(const text of (s.fields.code??'').split('\u23ce'))lines.push({text,blockId:s.id});
      }
    }
    return {lines,warnings};
  }

  /* ---- declarations ---- */
  const inline = new Set<string>(); const declared = new Set<string>();
  const lines_ = (t: string | string[]) => (Array.isArray(t) ? t : [t]).flatMap((x) => x.split('\n'));
  /** Picks inline declarations for the current scope and returns the lines to hoist. */
  const declare = (): string[] => {
    const hoisted: string[] = []; inline.clear(); declared.clear();
    vars.forEach((v, name) => {
      const decl = T?.decl?.[v.type]; const hoist = T?.hoist?.[v.type];
      if (v.firstBinder === 'param' || v.firstBinder === 'global' || v.firstBinder === 'declare') return;
      if (name.endsWith('_len') && vars.get(name.slice(0, -4))?.type === 'list' && [T?.hoist?.list ?? []].flat().some((h) => h.includes('{name}_len'))) return;
      if (v.type !== 'list' && v.firstBinder === 'set' && v.firstTop && decl) { inline.add(name); return; }
      if (v.type !== 'list' && v.binders.size === 1 && v.binders.has('for')) return; // the loop declares it
      if (hoist) lines_(hoist).forEach((h) => hoisted.push(fill(h, { name })));
    });
    return hoisted;
  };

  /* ---- statements ---- */
  const needsEntry=['rust','cpp','c','java','csharp'].includes(l.id);
  const library=needsEntry&&(opts.hasMain===false||(opts.hasMain===undefined&&prog.every(s=>s.kind==='function'||s.sourceScope)));
  const bodyIndent = opts.module||library ? 0 : l.bodyIndent ?? 0; const active: string[] = [];
  const iterNames = l.iter?.length ? l.iter : DEFAULT_ITER;
  const pickIter = () => iterNames.find((n) => !vars.has(n) && !active.includes(n)) ?? `${iterNames[0]}${active.length}`;
  const functionLines: CodeLine[] = []; let outputLines = lines;
  const put = (d: number, text: string, blockId?: string) => text.split('\n').forEach(x => outputLines.push({ text: l.indent.repeat(d) + x, blockId }));
  const unsupported = (d: number, what: string, id?: string) => { warn(`"${what}" is not supported by ${l.name}`); put(d, `${cmt} unsupported: ${what}`, id); };

  const walk = (ss: Stmt[], d: number) => {
    for (const s of ss) {
      const fx = l.functions;
      if (!fx && (s.kind === 'function' || s.kind === 'return' || s.kind === 'invoke')) { unsupported(d, s.kind, s.id); continue; }
      if (s.kind === 'function') {
        const ret = retTypes.get(signature(s));
        const type = fx!.types?.[ret === 'str' || ret === 'float' ? ret : ret ? 'int' : 'void'] ?? '';
        const params = s.params.map((p, i) => fill(fx!.param ?? '{name}', { name: p, type: fx!.types?.[paramTypes.get(signature(s))?.[i] === 'str' ? 'str' : paramTypes.get(signature(s))?.[i] === 'float' ? 'float' : 'int'] ?? '' })).join(', ') || fx!.noParams || '';
        const previous = outputLines; const outer = vars; const saved = [new Set(inline), new Set(declared)];
        const top=fx!.top||l.id==='rust';
        if (top) outputLines = functionLines;
        const at = top ? 0 : d;
        if(l.id==='rust'&&s.rust){
          const {visibility,parameters,result}=s.rust;
          put(at,(visibility?visibility+' ':'')+'fn '+s.name+'('+parameters+')'+(result?' -> '+result:'')+' {',s.id);
        }else put(at, (opts.module ? l.modules?.functionPrefix ?? '' : '') + fill(fx!.def.open, { name: s.name, params, type }), s.id);
        vars = scopes.get(s) ?? vars;
        if (fx!.global) writes.get(signature(s))?.forEach((name) => put(at + 1, fill(fx!.global!, { name })));
        declare().forEach((h) => put(at + 1, h));
        walk(s.body, at + 1);
        if (fx!.def.close) put(at, fx!.def.close, s.id);
        vars = outer; inline.clear(); declared.clear(); saved[0].forEach((x) => inline.add(x)); saved[1].forEach((x) => declared.add(x));
        outputLines = previous; continue;
      }
      if (s.kind === 'return') { put(d, s.value ? fill(fx!.return, { value: sink(s.value) }) : fx!.returnVoid, s.id); continue; }
      if (s.kind === 'invoke') { put(d, fill(fx!.call, { name: s.name, args: s.args.map((a) => ex(a)).join(', ') }), s.id); continue; }
      if (s.kind === 'custom') {
        const def = ownDef(l, s.block);
        if (!def) { warn(`Block "${s.block}" is not available in ${l.name}`); put(d, `${cmt} unsupported: ${s.block}`, s.id); continue; }
        if (def.import) continue; // written at the top
        if(def.sim==='list_nested'){
          try{put(d,renderRows(l.id,s.fields.name,s.fields.items,s.fields.binding),s.id);}
          catch(error){unsupported(d,String(error),s.id);}
          continue;
        }
        const open = fill(def.code.open, argMap(def, s.fields, s.inputs));
        if(s.block==='cpp.namespace'&&l.id==='cpp'&&s.bodies.body?.length&&
          s.bodies.body.every(child=>child.kind==='function')){
          if(!/^[A-Za-z_]\w*$/.test(s.fields.space??'')){
            unsupported(d,'Invalid C++ namespace name',s.id);
            continue;
          }
          // Infer signatures in this namespace independently of global names.
          const samples=new Map<string,Expr[]>();
          for(const fn of s.bodies.body){
            if(fn.kind!=='function')continue;
            const args=opts.argumentsByName?.get(s.fields.space+'::'+signature(fn));
            if(args)samples.set(signature(fn),args);
          }
          const group=generate(s.bodies.body,l,{module:true,argumentsByName:samples});
          group.warnings.forEach(warn);
          const header=opts.namespaceDeclarations;
          header?.push({text:open,scaffold:true});
          functionLines.push({text:open,blockId:s.id});
          for(const row of group.lines){
            if(/^#include|^using /.test(row.text)){
              if(!preSet.has(row.text)&&!extra.includes(row.text))extra.push(row.text);
              continue;
            }
            if(row.blockId&&/^\S.*\) \{$/.test(row.text))
              header?.push({text:l.indent+row.text.replace(/ \{$/,';'),scaffold:true});
            functionLines.push({...row,text:l.indent+row.text});
          }
          functionLines.push({text:'}',blockId:s.id});
          header?.push({text:'}',scaffold:true});
          continue;
        }
        // In C and C++, definitions and includes belong above main().
        const up = !!def.topLevel || !!(def.dynamic && d === bodyIndent && l.functions?.top && l.syntax?.topLevel && new RegExp(l.syntax.topLevel).test(open));
        const previous = outputLines; const at = up ? 0 : d; if (up) outputLines = functionLines;
        put(at, open, s.id);
        if (def.shape === 'container') {
          const b = def.args?.find((a) => a.kind === 'body'); walk(b ? s.bodies[b.name] ?? [] : [], at + 1);
          const close = def.code.close && fill(def.code.close, argMap(def, s.fields, s.inputs)); if (close) put(at, close, s.id);
        }
        outputLines = previous; continue;
      }
      let t = s.kind in l.templates ? l.templates[s.kind as keyof typeof l.templates] : undefined; let kind: string = s.kind;
      if (!t && s.kind === 'repeat' && l.templates.for) { // a language with only counting loops still gets repeat
        const it = pickIter(); t = l.templates.for; kind = 'repeatAsFor';
        put(d, fill(t.open, { name: it, from: '0', to: ex(s.times) }), s.id); active.push(it); walk(s.body, d + 1); active.pop(); if (t.close) put(d, t.close, s.id); continue;
      }
      if (!t) { unsupported(d, s.kind, s.id); continue; }
      switch (s.kind) {
        case 'set': {
          const d0 = inline.has(s.name) && !declared.has(s.name) ? T?.decl?.[vars.get(s.name)!.type] : undefined; declared.add(s.name);
          put(d, fill(d0 ?? t.open, { name: s.name, value: sink(s.value) }), s.id); break;
        }
        case 'change': {
          if (strict && vars.get(s.name)?.type === 'str' && T?.strConcat === false) warn(`${l.name} cannot add to text with +=`);
          put(d, fill(t.open, { name: s.name, value: sink(s.value) }), s.id); break;
        }
        case 'print': put(d, fill(t.open, { value: sink(s.value), fmt: T?.fmt?.[typeOf(s.value)] ?? '' }), s.id); break;
        case 'push': put(d, fill(t.open, { name: s.name, value: sink(s.value) }), s.id); break;
        case 'break': case 'continue': put(d, t.open, s.id); break;
        case 'repeat': { const it = pickIter(); put(d, fill(t.open, { times: ex(s.times), iter: it }), s.id); active.push(it); walk(s.body, d + 1); active.pop(); if (t.close) put(d, t.close, s.id); break; }
        case 'for':
          if(s.iterable){
            if(l.id!=='python'){unsupported(d,'Iterable loop requires Python',s.id);break;}
            put(d,'for '+s.name+' in '+ex(s.to)+':',s.id);walk(s.body,d+1);break;
          }
          put(d, fill(t.open, { name: s.name, from: ex(s.from), to: ex(s.to) }), s.id); walk(s.body, d + 1); if (t.close) put(d, t.close, s.id); break;
        case 'while': put(d, fill(t.open, { cond: ex(s.cond) }), s.id); walk(s.body, d + 1); if (t.close) put(d, t.close, s.id); break;
        case 'if': {
          let cur = s; put(d, fill(t.open, { cond: ex(s.cond) }), s.id);
          for (;;) {
            walk(cur.body, d + 1);
            const oe = cur.orelse; if (!oe?.length) break;
            const only = oe.length === 1 ? oe[0] : undefined;
            if (only && only.kind === 'if' && t.elseif) { cur = only; put(d, fill(t.elseif, { cond: ex(only.cond) }), only.id); continue; }
            if (t.else) { put(d, t.else, s.id); walk(oe, d + 1); } else { warn(`"else" is not supported by ${l.name}`); put(d, `${cmt} unsupported: else`); }
            break;
          }
          if (t.close) put(d, t.close, s.id); break;
        }
      }
      void kind;
    }
  };

  /* ---- assemble: prelude, hoisted declarations, program, postlude ---- */
  const pre = l.prelude ?? []; const preSet = new Set(pre.map((x) => x.trim()));
  const extra = [...imports].filter((x) => !preSet.has(x.trim()));
  const scaffold = (x: string) => lines.push({ text: x, scaffold: true });
  // Build the body first, so function definitions exist before the prelude is written.
  const body: CodeLine[] = []; outputLines = body;
  if (l.functions?.top && shared.size) { // shared variables live at file scope, above the functions
    const all = vars; vars = new Map([...all].filter(([n]) => shared.has(n)).map(([n, v]) => [n, { ...v, firstTop: false }]));
    outputLines = functionLines; declare().forEach((h) => put(0, pre.includes('{functions}')?'static '+h:h)); outputLines = body;
    vars = new Map([...all].map(([n, v]) => [n, shared.has(n) ? { ...v, firstBinder: 'global' } : v])); 
  }
  const mainVars = vars;
  declare().forEach((h) => put(bodyIndent, h));
  const local = prog.filter((s): s is Fn => s.kind === 'function');
  if (l.functions?.top && !pre.includes('{functions}') && local.length > 1) { // prototypes, so call order does not matter
    for (const [index, f] of local.entries()) {
      const before = functionLines.length; const at = outputLines;
      walk([{ ...f, body: [] }], 0); outputLines = at; vars = mainVars;
      const head = functionLines.splice(before)[0];
      functionLines.splice(index, 0, { text: head.text.replace(/\s*\{$/, ';'), scaffold: true });
    }
    declare();
  }
  if(needsEntry){
    // Keep file declarations with their definitions, outside the entry wrapper.
    for(const statement of prog){
      outputLines=statement.sourceScope?functionLines:body;
      walk([statement],statement.sourceScope?0:bodyIndent);
    }
    outputLines=body;
  }else walk(prog, bodyIndent);
  if(library&&!opts.module&&pre.includes('{functions}')){
    const head=pre.slice(0,pre.indexOf('{functions}')).flatMap(x=>x==='{imports}'?extra:[x]);
    head.forEach(scaffold);
    for(const row of [...functionLines,...body])lines.push({...row,text:l.indent+row.text});
    scaffold('}');
    return {lines,warnings};
  }
  if (opts.module||library) { // a module has the includes and the functions, but no entry point
    const top = [...extra, ...pre.filter((x) => /^(#include|import |using )/.test(x))].map((text) => ({ text, scaffold: true }));
    return { lines: [...top, ...functionLines, ...body.filter((x) => x.text.trim())], warnings };
  }
  if (extra.length && !pre.some((x) => x.trim() === '{imports}')) extra.forEach(scaffold);
  pre.forEach((x) => {
    if (x.trim() === '{functions}') {
      for (const line of functionLines) lines.push({...line,text:line.text?l.indent+line.text:''});
      functionLines.length=0;
      return;
    }
    if (x.trim() === '{imports}') { extra.forEach(scaffold); return; }
    if (functionLines.length && /^(?:int|fn)\s+main\s*\(/.test(x.trim())) { lines.push(...functionLines, { text: '' }); functionLines.length = 0; }
    scaffold(x);
  });
  lines.push(...functionLines, ...body);
  (l.postlude ?? []).forEach(scaffold);
  return { lines, warnings };
}
