import type { CodeLine, CustomBlockDef, Expr, LanguageConfigJSON, Stmt, VarType } from '../types';
import { exprsOf, walkExpr, walkStmts } from '../types/ast';

type Vars = Record<string, string>;
/** Only known placeholders are replaced, so literal braces such as Rust's "{}" survive. */
const fill = (t: string, m: Vars) => t.replace(/\{(\w+)\}/g, (s, k: string) => (k in m ? m[k] : s));
const PREC: Record<string, number> = { or: 1, and: 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
export const DEFAULT_ITER = ['i', 'j', 'k', 'l', 'm', 'n'];
const NAME_ARGS = ['field', 'name', 'number', 'dropdown'];

export const commentPrefix = (l: LanguageConfigJSON) => l.highlight?.lineComment ?? (l.syntaxHighlightMode === 'python' ? '#' : '//');

interface VarInfo { type: VarType; mixed: boolean; firstBinder: string; firstTop: boolean; binders: Set<string> }
export const ownDef = (l: LanguageConfigJSON, block: string): CustomBlockDef | undefined => (block.startsWith(`${l.id}.`) ? l.customBlocks?.find((d) => `${l.id}.${d.id}` === block) : undefined);
const fieldVal = (def: CustomBlockDef, fields: Record<string, string>, n: string) => fields[n] ?? String(def.args?.find((a) => a.name === n)?.default ?? '');

/** Regenerates code from the language-neutral program; the block program is never touched on hot-swap. */
export function generate(prog: Stmt[], l: LanguageConfigJSON): { lines: CodeLine[]; warnings: string[] } {
  const lines: CodeLine[] = []; const warnings: string[] = []; const seen = new Set<string>();
  const warn = (m: string) => { if (!seen.has(m)) { seen.add(m); warnings.push(m); } };
  const T = l.typing; const strict = !!T?.strict; const always = /^\(.*\)$/.test(l.binary.trim());
  const vars = new Map<string, VarInfo>(); const imports: string[] = [];
  const cmt = commentPrefix(l);

  /* ---- type inference (flow-insensitive, in program order) ---- */
  const typeOf = (e: Expr): VarType => {
    switch (e.k) {
      case 'str': return 'str';
      case 'var': { const t = vars.get(e.n)?.type; return t === 'list' ? 'int' : t ?? 'int'; }
      case 'idx': { const b = e.a.k === 'var' ? vars.get(e.a.n)?.type : typeOf(e.a); return b === 'str' ? 'str' : 'int'; }
      case 'bin': return e.op === '+' && (typeOf(e.a) === 'str' || typeOf(e.b) === 'str') ? 'str' : 'int';
      case 'custom': return ownDef(l, e.block)?.valueType ?? 'int';
      default: return 'int';
    }
  };
  const bind = (name: string, type: VarType, binder: string, depth: number) => {
    const v = vars.get(name);
    if (!v) { vars.set(name, { type, mixed: false, firstBinder: binder, firstTop: binder === 'set' && depth === 0, binders: new Set([binder]) }); return; }
    v.binders.add(binder);
    if (v.type !== type) { v.mixed = true; if (strict) warn(`"${name}" holds both ${v.type === 'str' ? 'text' : v.type === 'list' ? 'a list' : 'numbers'} and ${type === 'str' ? 'text' : type === 'list' ? 'a list' : 'numbers'}, but ${l.name} needs one type per variable`); }
  };
  const need = (def: CustomBlockDef | undefined) => def?.needs?.forEach((n) => { if (!imports.includes(n)) imports.push(n); });
  walkStmts(prog, (s, depth) => {
    switch (s.kind) {
      case 'set': bind(s.name, typeOf(s.value), 'set', depth); break;
      case 'change': bind(s.name, vars.get(s.name)?.type ?? 'int', 'change', depth); break;
      case 'push': bind(s.name, 'list', 'push', depth); if (strict && typeOf(s.value) === 'str') warn(`Lists of text are not supported in ${l.name}; "${s.name}" can only hold numbers`); break;
      case 'for': bind(s.name, 'int', 'for', depth); break;
      case 'custom': { const d = ownDef(l, s.block); need(d); d?.defines?.forEach((x) => { const n = fieldVal(d, s.fields, x.arg); if (n) bind(n, x.type, 'custom', depth); }); break; }
    }
    exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'custom') need(ownDef(l, x.block)); }));
  });

  /* ---- expressions ---- */
  const lenOf = (a: Expr, name: string) => { const t = a.k === 'var' ? vars.get(a.n)?.type : typeOf(a); return fill(t === 'str' && T?.lenStr ? T.lenStr : l.len ?? 'len({a})', { a: name }); };
  const BOOL_OPS = ['<', '>', '<=', '>=', '==', '!=', 'and', 'or'];
  const isBool = (e: Expr) => e.k === 'not' || (e.k === 'bin' && BOOL_OPS.includes(e.op));
  /** Expression written where its value is stored or shown: booleans become 0/1 in languages that would show True/true. */
  const sink = (e: Expr): string => { const t = ex(e); return l.boolToInt && isBool(e) ? fill(l.boolToInt, { a: t }) : t; };
  /** Operand of an arithmetic/comparison operator: strict languages refuse to mix a bool with a number. */
  const arg = (e: Expr, op: string, p: number, right: boolean) => (strict && l.boolToInt && op !== 'and' && op !== 'or' && isBool(e) ? fill(l.boolToInt, { a: ex(e) }) : ex(e, p, right));
  const operand = (e: Expr): string => (e.k === 'var' ? e.n : ex(e, 99));
  const ex = (e: Expr, P = 0, right = false): string => {
    switch (e.k) {
      case 'num': return String(e.v);
      case 'str': return JSON.stringify(e.v);
      case 'var': return vars.get(e.n)?.type === 'list' ? lenOf(e, e.n) : e.n; // simulator reads a list variable as its length
      case 'not': { const t = l.not ?? '!{a}'; const s = fill(t, { a: ex(e.a, 99) }); return P >= 3 && P !== 99 && /^[A-Za-z]/.test(t) ? `(${s})` : s; }
      case 'len': return lenOf(e.a, operand(e.a));
      case 'idx': {
        const base = l.indexBase ?? 0; const at: Expr = !base ? e.b : e.b.k === 'num' ? { k: 'num', v: e.b.v + base } : { k: 'bin', op: '+', a: e.b, b: { k: 'num', v: base } };
        return fill(l.idx ?? '{a}[{b}]', { a: operand(e.a), b: ex(at) });
      }
      case 'call': return `${e.name}(${e.args.map((a) => ex(a)).join(', ')})`;
      case 'custom': {
        const d = ownDef(l, e.block); if (!d) { warn(`Block "${e.block}" is not available in ${l.name}`); return '0'; }
        const text = fill(d.code.open, argMap(d, e.fields, e.inputs));
        return P > 0 && !/^[\w.:]+\(.*\)$/.test(text) ? `(${text})` : text;
      }
      case 'bin': {
        const ta = typeOf(e.a), tb = typeOf(e.b); const p = PREC[e.op] ?? 5;
        if (ta === 'str' || tb === 'str') {
          if (e.op === '+') { if (strict && ta !== tb) warn(`Joining text and numbers with + does not work in ${l.name}`); else if (T?.strConcat === false) warn(`${l.name} cannot join text with +`); }
          else if (e.op === '==' || e.op === '!=') { const t = e.op === '==' ? T?.strEq : T?.strNe; if (t && ta === tb) { const s = fill(t, { a: ex(e.a), b: ex(e.b) }); return P >= 3 ? `(${s})` : s; } }
          else if (strict && p === 4) warn(`Comparing text with ${e.op} is not supported in ${l.name}`);
        }
        const o = l.opTemplates?.[e.op];
        if (o) return fill(o, { a: arg(e.a, e.op, p, false), b: arg(e.b, e.op, p, true) });
        const text = fill(l.binary, { a: arg(e.a, e.op, p, false), b: arg(e.b, e.op, p, true), op: l.ops?.[e.op] ?? e.op });
        if (always) return text;
        return p < P || (p === P && (right || p === 3 || p === 4)) ? `(${text})` : text;
      }
    }
  };
  const argMap = (d: CustomBlockDef, fields: Record<string, string>, inputs: Record<string, Expr>): Vars => {
    const m: Vars = {};
    for (const a of d.args ?? []) {
      if (NAME_ARGS.includes(a.kind)) m[a.name] = fieldVal(d, fields, a.name);
      else if (a.kind === 'input') m[a.name] = ex(inputs[a.name] ?? { k: 'num', v: Number(a.default ?? 0) || 0 });
    }
    return m;
  };

  /* ---- declarations ---- */
  const hoisted: string[] = []; const inline = new Set<string>(); const declared = new Set<string>();
  const lines_ = (t: string | string[]) => (Array.isArray(t) ? t : [t]).flatMap((x) => x.split('\n'));
  vars.forEach((v, name) => {
    const decl = T?.decl?.[v.type]; const hoist = T?.hoist?.[v.type];
    if (v.type !== 'list' && v.firstBinder === 'set' && v.firstTop && decl) { inline.add(name); return; }
    if (v.type !== 'list' && v.binders.size === 1 && v.binders.has('for')) return; // the loop declares it
    if (hoist) lines_(hoist).forEach((h) => hoisted.push(fill(h, { name })));
  });

  /* ---- statements ---- */
  const bodyIndent = l.bodyIndent ?? 0; const active: string[] = [];
  const iterNames = l.iter?.length ? l.iter : DEFAULT_ITER;
  const pickIter = () => iterNames.find((n) => !vars.has(n) && !active.includes(n)) ?? `${iterNames[0]}${active.length}`;
  const functionLines: CodeLine[] = []; let outputLines = lines;
  const put = (d: number, text: string, blockId?: string) => text.split('\n').forEach((x, i) => outputLines.push({ text: l.indent.repeat(d) + x, blockId: i === 0 ? blockId : undefined }));
  const unsupported = (d: number, what: string, id?: string) => { warn(`"${what}" is not supported by ${l.name}`); put(d, `${cmt} unsupported: ${what}`, id); };

  const walk = (ss: Stmt[], d: number) => {
    for (const s of ss) {
      if (s.kind === 'function') {
        const isC = l.id === 'c' || l.id === 'cpp';
        const hasReturn = s.body.some((x) => x.kind === 'return');
        const params = s.params.map((p) => isC ? `int ${p}` : p).join(', ');
        const head = l.id === 'python' ? `def ${s.name}(${s.params.join(', ')}):` : isC ? `${hasReturn ? 'int' : 'void'} ${s.name}(${params || 'void'}) {` : `${s.name}(${params}) {`;
        const previous = outputLines; if (isC) outputLines = functionLines;
        put(isC ? 0 : d, head, s.id); walk(s.body, isC ? 1 : d + 1); if (isC) put(0, '}');
        outputLines = previous; continue;
      }
      if (s.kind === 'return') { put(d, s.value ? `return ${sink(s.value)}${l.id === 'python' ? '' : ';'}` : 'return;', s.id); continue; }
      if (s.kind === 'invoke') { put(d, `${s.name}(${s.args.map((a) => ex(a)).join(', ')})${l.id === 'python' ? '' : ';'}`, s.id); continue; }
      if (s.kind === 'custom') {
        const def = ownDef(l, s.block);
        if (!def) { warn(`Block "${s.block}" is not available in ${l.name}`); put(d, `${cmt} unsupported: ${s.block}`, s.id); continue; }
        put(d, fill(def.code.open, argMap(def, s.fields, s.inputs)), s.id);
        if (def.shape === 'container') {
          const b = def.args?.find((a) => a.kind === 'body'); walk(b ? s.bodies[b.name] ?? [] : [], d + 1);
          if (def.code.close) put(d, def.code.close);
        }
        continue;
      }
      let t = s.kind in l.templates ? l.templates[s.kind as keyof typeof l.templates] : undefined; let kind: string = s.kind;
      if (!t && s.kind === 'repeat' && l.templates.for) { // a language with only counting loops still gets repeat
        const it = pickIter(); t = l.templates.for; kind = 'repeatAsFor';
        put(d, fill(t.open, { name: it, from: '0', to: ex(s.times) }), s.id); active.push(it); walk(s.body, d + 1); active.pop(); if (t.close) put(d, t.close); continue;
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
        case 'repeat': { const it = pickIter(); put(d, fill(t.open, { times: ex(s.times), iter: it }), s.id); active.push(it); walk(s.body, d + 1); active.pop(); if (t.close) put(d, t.close); break; }
        case 'for': put(d, fill(t.open, { name: s.name, from: ex(s.from), to: ex(s.to) }), s.id); walk(s.body, d + 1); if (t.close) put(d, t.close); break;
        case 'while': put(d, fill(t.open, { cond: ex(s.cond) }), s.id); walk(s.body, d + 1); if (t.close) put(d, t.close); break;
        case 'if': {
          let cur = s; put(d, fill(t.open, { cond: ex(s.cond) }), s.id);
          for (;;) {
            walk(cur.body, d + 1);
            const oe = cur.orelse; if (!oe?.length) break;
            const only = oe.length === 1 ? oe[0] : undefined;
            if (only && only.kind === 'if' && t.elseif) { cur = only; put(d, fill(t.elseif, { cond: ex(only.cond) }), only.id); continue; }
            if (t.else) { put(d, t.else); walk(oe, d + 1); } else { warn(`"else" is not supported by ${l.name}`); put(d, `${cmt} unsupported: else`); }
            break;
          }
          if (t.close) put(d, t.close); break;
        }
      }
      void kind;
    }
  };

  /* ---- assemble: prelude, hoisted declarations, program, postlude ---- */
  const pre = l.prelude ?? []; const preSet = new Set(pre.map((x) => x.trim()));
  const extra = imports.filter((x) => !preSet.has(x.trim()));
  const scaffold = (x: string) => lines.push({ text: x, scaffold: true });
  if (extra.length && !pre.some((x) => x.trim() === '{imports}')) extra.forEach(scaffold);
  pre.forEach((x) => {
    if (x.trim() === '{imports}') { extra.forEach(scaffold); return; }
    if (functionLines.length && /^int\s+main\s*\(/.test(x.trim())) { lines.push(...functionLines, { text: '' }); }
    scaffold(x);
  });
  hoisted.forEach((h) => put(bodyIndent, h));
  walk(prog, bodyIndent);
  (l.postlude ?? []).forEach(scaffold);
  return { lines, warnings };
}
