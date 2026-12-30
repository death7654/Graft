import type { CustomArg, CustomBlockDef, Expr, LanguageConfigJSON, Stmt, Template } from '../types';
import {implicitLoopStart,implicitNumber} from './implicitOperands';
import {parseRows} from './nestedArray';
import { usesVar } from '../types/ast';
import { commentPrefix, DEFAULT_ITER } from './generator';

const LEVELS = [['or'], ['and'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
const WORD: Record<string, string> = { '||': 'or', or: 'or', '&&': 'and', and: 'and', '//': '/', '~=': '!=' };
const TOKEN = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\d+(?:\.\d+)?|[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||~=|\/\/|[-+*/%$<>()!\[\].,:]/g;
const IDENT = '[A-Za-z_]\\w*';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------- per-language tables, built once and cached ---------- */
interface CallForm { block: string; head: string[]; order: string[] }
interface Tables { member?:string; literals:Map<string,string>; byHead: Map<string,CallForm>; wrappers: RegExp[]; rewrites: [RegExp, string][] }

/** Turns a template such as "{a}.size()" into a regular expression; `slot` says what each {placeholder} matches. */
const tplRegex = (t: string, slot: (k: string) => string) => {
  let src = ''; let last = 0;
  for (const m of t.matchAll(/\{(\w+)\}/g)) { src += esc(t.slice(last, m.index)); src += slot(m[1]); last = m.index! + m[0].length; }
  return src + esc(t.slice(last));
};
const tables = new WeakMap<LanguageConfigJSON, Tables>();
function tablesFor(l: LanguageConfigJSON): Tables {
  const hit = tables.get(l); if (hit) return hit;
  const rewrites: [RegExp, string][] = []; const wrappers: RegExp[] = []; const T = l.typing;
  const simple = (k: string) => (k === 'a' ? `\\s*(${IDENT})\\s*` : '.+?');
  for (const t of [l.len, T?.lenStr]) if (t && !/^len\(\{a\}\)$/.test(t)) rewrites.push([new RegExp(tplRegex(t, simple).replace(/\\ /g, '\\s*'), 'g'), 'len($1)']);
  const pair = () => `\\s*([^,()]+?)\\s*`;
  if (T?.strEq) rewrites.push([new RegExp(tplRegex(T.strEq, pair), 'g'), '($1 == $2)']);
  if (T?.strNe) rewrites.push([new RegExp(tplRegex(T.strNe, pair), 'g'), '($1 != $2)']);
  for (const t of Object.values(l.opTemplates ?? {})) { if (t === '(math.modf({a} / {b}))') continue;
    const m = t.match(/^(.*\()\{a\}.*\{b\}\)$/); if (m) wrappers.push(new RegExp(`(?<![\\w.])${esc(m[1])}`, 'g')); }
  const calls: CallForm[] = [];
  const literals=new Map<string,string>();
  const bw = l.boolToInt?.match(/^(.*\()\{a\}\)$/);
  for (const d of l.customBlocks ?? []) {
    if (d.shape !== 'value') continue;
    if(!d.args?.length&&/^[A-Za-z_]\w*$/.test(d.code.open))literals.set(d.code.open,l.id+'.'+d.id);
    const m = d.code.open.match(/^([A-Za-z_][\w.:]*)\(((?:\{\w+\}(?:,\s*)?)*)\)$/); if (!m) continue;
    calls.push({ block: `${l.id}.${d.id}`, head: m[1].match(TOKEN) ?? [], order: [...m[2].matchAll(/\{(\w+)\}/g)].map((x) => x[1]) });
  }
  if (bw && !calls.some((c) => bw[1].startsWith(`${c.head[0]}(`) && c.head.length === 1)) wrappers.push(new RegExp(`(?<![\\w.])${esc(bw[1])}`, 'g'));
  const byHead = new Map<string,CallForm>();
  for (const c of calls) {
    const name=c.head.join('');
    if (!byHead.has(name)) byHead.set(name,c);
  }
  const t = { member:l.customBlocks?.find(d=>d.sim==='member_read')?.code.open,literals, byHead, wrappers, rewrites }; tables.set(l, t); return t;
}

function decodeNumericForms(src: string, l: LanguageConfigJSON) {
  const stack: number[] = [];
  const divisions = new Map<number, number>();
  const parts = src.split('');
  const suffix = l.boolToInt?.split('{a}')[1];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '(') stack.push(i);
    if (src[i] !== ')') continue;
    const start = stack.pop();
    if (start === undefined) continue;
    const parent = stack[stack.length - 1];
    if (suffix && src.startsWith(suffix, i) && parent === start - 1) {
      parts.fill('', i + 1, i + suffix.length - 1);
    }
    if (l.id === 'lua' && src.slice(start - 10, start) === '(math.modf' && src[i+1] === ')')
      parts.fill('', start - 9, start);
    if (l.id === 'ruby' && src.startsWith(').truncate', i) && src[start+1] === '(') {
      const split = divisions.get(start);
      if (split !== undefined) {
        parts[split] = ' / ';
        parts.fill('', split + 1, split + 5);
        parts.fill('', i + 1, i + 10);
      }
    }
    if (l.id === 'ruby' && src.startsWith(').fdiv(', i)) {
      if (parent === start - 1) divisions.set(start - 1, i + 1);
    }
  }
  return parts.join('');
}

/* ---------- expressions ---------- */
/** Language-neutral expression reader: accepts && / and, || / or, ! / not, len(x) / x.length, x[i], -n and the pack's value blocks. */
export function parseExpr(src0: string, l: LanguageConfigJSON): Expr {
  // Decode pack-specific infix tokens outside strings, longest first (R uses %% and %/%).
  const operators = Object.entries(l.ops ?? {}).filter(([op, token]) => token !== op && token.includes('%'));
  if (operators.length) {
    const map = new Map(operators.map(([op, token]) => [token, op]));
    const pattern = [...map.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
    src0 = src0.replace(new RegExp(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/.source + '|' + pattern, 'g'), token => map.get(token) ?? token);
  }
  // Pack rewrites may span a string argument. Keep its quotes in the
  // expression but hide its contents until all rewrites are finished.
  const quoted:string[]=[];
  const tb=tablesFor(l);
  let src=src0.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g,
    token=>'"'+(quoted.push(token)-1)+'"');
  if(l.id==='rust')src=src.replace(/\[\(([^\[\]]*)\) as usize\]/g,'[$1]');
  // Unwrap only generated, balanced forms. Quoted contents are hidden above.
  if (l.id === 'lua' || l.id === 'ruby') src = decodeNumericForms(src, l);
  tb.wrappers.forEach((w) => { src = src.replace(w, '('); });
  tb.rewrites.forEach(([re, to]) => { src = src.replace(re, to); });
  if(quoted.length)src=src.replace(/"(\d+)"/g,(token,index:string)=>quoted[Number(index)]??token);
  const bad = src.replace(TOKEN, '').trim(); if (bad) throw new Error(`Unexpected "${bad[0]}"`);
  const t = src.match(TOKEN) ?? []; let i = 0;
  const close = () => { if (t[i++] !== ')') throw new Error('Missing a closing )'); };
  const lvl = (n: number): Expr => {
    if (n === LEVELS.length) return unary();
    let a = lvl(n + 1);
    while (i < t.length && LEVELS[n].includes(WORD[t[i]] ?? t[i])) { const op = WORD[t[i]] ?? t[i]; i++; a = { k: 'bin', op, a, b: lvl(n + 1) }; }
    return a;
  };
  const unary = (): Expr => {
    if(t[i]==='*'&&l.customBlocks?.some(d=>d.id==='dereference'&&d.sim==='deref')){
      i++;const pointer=t[i++];
      if(!pointer||!/^\w+$/.test(pointer))throw Error('Expected a pointer name');
      return {k:'custom',block:l.id+'.dereference',fields:{pointer},inputs:{}};
    }
    if (t[i] === '!' || t[i] === 'not') { i++; return { k: 'not', a: unary() }; }
    if (t[i] === '-') { i++; const a = unary(); return a.k === 'num' ? { k: 'num', v: -a.v } : { k: 'bin', op: '-', a: implicitNumber(0,'negation'), b: a }; }
    return postfix();
  };
  const postfix = (): Expr => {
    let e = atom();
    for (;;) {
      if (l.idx==='{a}.get({b})' && t[i]==='.' && t[i+1]==='get' && t[i+2]==='(') {
        i+=3;
        const b=lvl(0); close();
        e={k:'idx',a:e,b};
      }
      else if (t[i] === '[') {
        i++;
        const double=l.id==='r'&&t[i]==='[';
        if(double)i++;
        let b = lvl(0);
        if(t[i++]!==']'||(double&&t[i++]!==']'))throw new Error('Missing a closing ]');
        const base = l.indexBase ?? 0; // blocks count from 0, so undo the language's offset
        if (base) b = b.k === 'num' ? { k: 'num', v: b.v - base } : b.k === 'bin' && b.op === '+' && b.b.k === 'num' && b.b.v === base ? b.a : { k: 'bin', op: '-', a: b, b: implicitNumber(base,'indexBase') };
        e = { k: 'idx', a: e, b };
      }
      else if (t[i] === '.' && t[i + 1] === 'length') { i += 2; e = { k: 'len', a: e }; }
      else return e;
    }
  };
  const atom = (): Expr => {
    const x = t[i++];
    if (x === undefined) throw new Error('The expression is unfinished');
    if (/^[A-Za-z_]/.test(x)) {
      let end=i;
      while (t[end]==='.' || t[end]===':') {
        end++;
        if (/^[A-Za-z_]/.test(t[end]??'')) end++;
      }
      const c=t[end]==='(' ? tb.byHead.get(t.slice(i-1,end).join('')) : undefined;
      if (c && x === c.head[0] && c.head.every((h, k) => t[i - 1 + k] === h) && t[i - 1 + c.head.length] === '(') {
        i += c.head.length; const inputs: Record<string, Expr> = {};
        for (let k = 0; k < c.order.length; k++) { if (k) { if (t[i++] !== ',') throw new Error('Expected a comma between the arguments'); } inputs[c.order[k]] = lvl(0); }
        close(); return { k: 'custom', block: c.block, fields: {}, inputs };
      }
    }
    if (x === '(') { const e = lvl(0); close(); return e; }
    if (/^\d+(\.\d+)?$/.test(x)) return { k: 'num', v: +x };
    if (x[0] === '"' || x[0] === "'") return { k: 'str', v: x.slice(1, -1).replace(/\\(.)/g, (_, c: string) => (({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[c] ?? c)) };
    const literal=tablesFor(l).literals.get(x);
    if(literal)return {k:'custom',block:literal,fields:{},inputs:{}};
    if (/^(true|True)$/.test(x)) return { k: 'num', v: 1 };
    if (/^(false|False)$/.test(x)) return { k: 'num', v: 0 };
    if (x === 'len' && t[i] === '(') { i++; const a = lvl(0); close(); return { k: 'len', a }; }
    if(tb.member&&/^[A-Za-z_]/.test(x)&&['.','$'].includes(t[i])&&tb.member==='{object}'+t[i]+'{field}'&&
        /^[A-Za-z_]/.test(t[i+1]??'')&&t[i+1]!=='length'&&t[i+2]!=='('){
      const field=t[i+1];i+=2;
      return {k:'custom',block:l.id+'.member_read',fields:{object:x,field},inputs:{}};
    }
    if((l.id==='cpp'||l.id==='neutral')&&t[i]===':'&&t[i+1]===':'&&/^[A-Za-z_]\w*$/.test(t[i+2]??'')){
      const field=t[i+2];i+=3;
      if(t[i]==='('){
        i++;const args:Expr[]=[];
        while(t[i]!==')'){args.push(lvl(0));if(t[i]!==',')break;i++;}
        close();return {k:'call',name:x+'::'+field,args};
      }
      return {k:'custom',block:'cpp.namespace_read',fields:{space:x,field},inputs:{}};
    }
    let name = x;
    while (/^[A-Za-z_]/.test(x) && t[i] === '.' && t[i + 1] !== 'length' && !(l.idx==='{a}.get({b})' && t[i+1]==='get') && /^[A-Za-z_]/.test(t[i + 1] ?? '')) { name += `.${t[i + 1]}`; i += 2; }
    if (/^[A-Za-z_][\w.]*$/.test(name) && t[i] === '(') {
      i++; const args: Expr[] = [];
      if (t[i] !== ')') { for (;;) { args.push(lvl(0)); if (t[i] === ')') break; if (t[i++] !== ',') throw new Error('Expected a comma between arguments'); } }
      close(); return { k: 'call', name, args };
    }
    if (/^[A-Za-z_]/.test(x) && name === x) return { k: 'var', n: x };
    throw new Error(`Unexpected "${x}"`);
  };
  const e = lvl(0);
  if (i < t.length) throw new Error(`Unexpected "${t[i]}"`);
  return e;
}

/* ---------- line rules ---------- */
type Group = { key: string; kind: 'name' | 'expr' | 'text' | 'number' | 'choice' | 'ignore' };
/** Compiles a template into a line matcher. Whitespace is forgiving, and a repeated name (as in "for i … i < n … i++") must match itself. */
function compile(tpl: string, kindOf: (k: string) => { kind: Group['kind']; options?: string[]; pattern?: string }) {
  const groups: Group[] = []; const first = new Map<string, number>(); let src = ''; let last = 0; let n = 0;
  const wordish = (c: string | undefined) => !!c && /[\w{}]/.test(c);
  const lit = (s: string, before: string, after: string) => {
    let out = ''; let at = 0;
    for (const m of s.matchAll(/\s+/g)) {
      out += esc(s.slice(at, m.index)); const end = m.index! + m[0].length;
      out += wordish(m.index === 0 ? before : s[m.index! - 1]) && wordish(end >= s.length ? after : s[end]) ? '\\s+' : '\\s*'; at = end;
    }
    return out + esc(s.slice(at));
  };
  const parts = [...tpl.matchAll(/\{(\w+)\}/g)];
  parts.forEach((m, idx) => {
    const lead = tpl.slice(last, m.index); src += lit(lead, idx === 0 ? '' : '}', '{'); last = m.index! + m[0].length;
    const k = m[1]; const info = kindOf(k);
    if (info.kind === 'ignore' ) { src += '%[-\\w.]+'; return; }
    if (first.has(k) && (info.kind === 'name')) { src += `\\${first.get(k)}`; return; }
    n++; first.set(k, n); groups.push({ key: k, kind: info.kind });
    src += info.pattern ? `(${info.pattern})` : info.kind === 'name' ? `(${IDENT})` : info.kind === 'number' ? '(-?\\d+)' : info.kind === 'choice' ? `(${(info.options ?? []).map(esc).join('|')})` : info.kind === 'text' ? '(.+?)' : '(.+?)';
  });
  src += lit(tpl.slice(last), parts.length ? '}' : '', '');
  return { re: new RegExp(`^${src}$`), groups };
}

const builtinSlot = (k: string): { kind: Group['kind'] } => (k === 'name' || k === 'iter' ? { kind: 'name' } : k === 'fmt' ? { kind: 'ignore' } : { kind: 'expr' });
const argSlot = (args: CustomArg[]) => (k: string): { kind: Group['kind']; options?: string[]; pattern?: string } => {
  const a = args.find((x) => x.name === k); if (!a) return { kind: 'ignore' };
  return a.kind === 'input' ? { kind: 'expr' } : a.kind === 'name' ? { kind: 'name' } : a.kind === 'number' ? { kind: 'number' } : a.kind === 'dropdown' ? { kind: 'choice', options: a.options } : { kind: 'text', pattern: a.pattern };
};

interface Rule { kind: string; re: RegExp; groups: Group[]; def?: CustomBlockDef }
interface Compiled { rules: Rule[]; skips: { re: RegExp; companion?: boolean }[]; elseRe?: RegExp; elseifRe?: RegExp; elseifKeys: string[]; closers: Set<string> }
const compiled = new WeakMap<LanguageConfigJSON, Compiled>();
function compileLanguage(l: LanguageConfigJSON): Compiled {
  const hit = compiled.get(l); if (hit) return hit;
  const rules: Rule[] = []; const skips: Compiled['skips'] = []; const closers = new Set<string>();
  const order = ['for', 'repeat', 'while', 'if', 'print', 'push', 'change', 'break', 'continue', 'set'] as const;
  for (const kind of order) {
    const t = l.templates[kind]; if (!t) continue; if (t.close) closers.add(t.close.trim());
    const pats = [t.open, ...(t.alts ?? []), ...(kind === 'set' ? Object.values(l.typing?.decl ?? {}) : [])];
    for (const p of pats) { const c = compile(p.trim(), builtinSlot); rules.push({ kind, ...c }); }
  }
  if(l.id==='python')rules.push({kind:'iterate',re:/^for\s+([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)?)\s+in\s+(.+):$/,
    groups:[{key:'name',kind:'text'},{key:'to',kind:'expr'}]});
  for (const d of l.customBlocks ?? []) {
    if (d.shape === 'value' || d.dynamic || d.sim==='list_nested') continue; if (d.code.close) closers.add(d.code.close.trim());
    for (const p of [d.code.open, ...(d.code.alts ?? [])]) { const c = compile(p.trim(), argSlot(d.args ?? [])); rules.push({ kind: 'custom', ...c, def: d }); }
  }
  // A list constructor such as x <- c(1, 2) also looks like an ordinary assignment.
  const specific = (r: Rule) => Number(r.def?.category==='designed' || r.def?.category==='idioms'&&r.def.sim!=='times' || r.def?.nativeOnly || !!r.def?.sim && ['list_repeat','list_new','assign','list_sort','list_pop','outer_assign','set_new','set_add'].includes(r.def.sim));
  rules.sort((a, b) => specific(b) - specific(a));
  // lines the generator writes around the program, which code reading should ignore
  const lit = (s: string) => ({ re: new RegExp(`^${esc(s.trim()).replace(/\s+/g, '\\s*')}$`) });
  [...(l.prelude ?? []), ...(l.postlude ?? [])].forEach((x) => { if (x.trim() && x.trim() !== '{imports}') skips.push(lit(x)); });
  (l.customBlocks ?? []).forEach((d) => d.needs?.forEach((x) => skips.push(lit(x))));
  (l.skip ?? []).forEach((x) => skips.push({ re: new RegExp(x) }));
  for (const h of Object.values(l.typing?.hoist ?? {})) {
    const ls = (Array.isArray(h) ? h : [h]).flatMap((x) => x.split('\n'));
    ls.forEach((line, i) => skips.push({ re: compile(line.trim(), (k) => (k === 'name' ? { kind: 'name' } : { kind: 'ignore' })).re, companion: i > 0 }));
  }
  if (l.functions?.def.close) closers.add(l.functions.def.close.trim());
  const ie = l.templates.if; let elseifKeys: string[] = [];
  const elseifC = ie?.elseif ? compile(ie.elseif.trim(), builtinSlot) : undefined; if (elseifC) elseifKeys = elseifC.groups.map((g) => g.key);
  const out: Compiled = { rules, skips, elseRe: ie?.else ? new RegExp(`^${esc(ie.else.trim()).replace(/\s+/g, '\\s*')}$`) : undefined, elseifRe: elseifC?.re, elseifKeys, closers };
  compiled.set(l, out); return out;
}

const build = (rule: Rule, f: Record<string, string>, id: string, l: LanguageConfigJSON): Stmt => {
  const x = (k: string) => parseExpr(f[k], l); const kind = rule.kind;
  switch (kind) {
    case 'set': case 'change': case 'push': return { id, kind, name: f.name, value: x('value') };
    case 'print': return { id, kind, value: x('value') };
    case 'repeat': return { id, kind, times: x('times'), body: [] };
    case 'while': return { id, kind, cond: x('cond'), body: [] };
    case 'if': return { id, kind, cond: x('cond'), body: [] };
    case 'iterate': return {id,kind:'for',iterable:true,name:f.name,from:implicitLoopStart(),to:x('to'),body:[]};
    case 'for': return { id, kind, name: f.name, from: f.from ? x('from') : implicitLoopStart(), to: x('to'), body: [] };
    case 'break': case 'continue': return { id, kind };
    default: {
      const d = rule.def!; const fields: Record<string, string> = {}; const inputs: Record<string, Expr> = {}; const bodies: Record<string, Stmt[]> = {};
      for (const a of d.args ?? []) { if (a.kind === 'input') inputs[a.name] = x(a.name); else if (a.kind === 'body') bodies[a.name] = []; else fields[a.name] = f[a.name] ?? ''; }
      return { id, kind: 'custom', block: `${l.id}.${d.id}`, fields, inputs, bodies };
    }
  }
};

/** `for i = 0 .. n` with an unused loop-counter name is what a repeat block writes, so read it back as repeat. */
export function normalise(ss: Stmt[], l: LanguageConfigJSON): Stmt[] {
  const names = l.iter?.length ? l.iter : DEFAULT_ITER;
  return ss.map((s): Stmt => {
    if (s.kind === 'for') {
      const body = normalise(s.body, l);
      if (!s.iterable && l.templates.repeat && s.from.k === 'num' && s.from.v === 0 && names.includes(s.name) && !usesVar(body, s.name)) return { id: s.id, kind: 'repeat', times: s.to, body };
      return { ...s, body };
    }
    if (s.kind === 'repeat' || s.kind === 'while' || s.kind === 'function') return { ...s, body: normalise(s.body, l) };
    if (s.kind === 'if') return { ...s, body: normalise(s.body, l), orelse: s.orelse ? normalise(s.orelse, l) : undefined };
    if (s.kind === 'custom') return { ...s, bodies: Object.fromEntries(Object.entries(s.bodies).map(([k, v]) => [k, normalise(v, l)])) };
    return s;
  });
}

interface Frame { record?: boolean; fn?: boolean; mode: 'brace' | 'indent'; col: number; body: Stmt[]; ifStmt?: Extract<Stmt, { kind: 'if' }> }

/** Reads code written in the active language back into the neutral program (the inverse of generate()). */
export { parseCode, parseCode as parseLines } from './dynamic';
/** The line reader. `header` skips tidying, for reading one statement header at a time. */
export function lowerLines(text: string, l: LanguageConfigJSON, header = false, record = false, ends?:Map<string,number>): { prog?: Stmt[]; error?: { line: number; msg: string } } {
  const C = compileLanguage(l); const cmt = commentPrefix(l);
  const nested=l.customBlocks?.some(d=>d.sim==='list_nested');
  const root: Stmt[] = []; const stack: Frame[] = [{ record, mode: 'indent', col: -1, body: root }];
  const top = () => stack[stack.length - 1]; const listNames = new Set<string>();
  const lines = text.split('\n');
  for (let ln = 0; ln < lines.length; ln++) {
    const raw = lines[ln].replace(/\t/g, l.indent); const s = raw.trim();
    if (!s || s.startsWith(cmt) || s.startsWith('//') || s.startsWith('#')) continue;
    const col = raw.length - raw.trimStart().length;
    try {
      if (C.closers.has(s)) { while (top().mode === 'indent' && top().col >= 0) stack.pop(); if (top().mode === 'brace') stack.pop(); continue; }
      const id = `L${ln + 1}`;
      const fx = l.functions;
      const isElseLine = !!((C.elseRe && C.elseRe.test(s)) || (C.elseifRe && C.elseifRe.test(s)));
      const dedent = () => { if (!isElseLine) while (top().mode === 'indent' && top().col >= col && top().col >= 0) stack.pop(); };
      let rows=nested&&parseRows(l.id,s,id);
      // Only consume continuation lines after the pack recognizes the entire
      // literal. Leave unrelated assignments and native regions untouched.
      if(nested&&!rows&&/(?:=|<-)\s*(?:\[|\{|vec!\s*\[|list\s*\(|new\s+)/.test(s)){
        let balance=0,size=0;
        for(let end=ln;end<lines.length;end++){
          const part=lines[end];
          size+=part.length+1;
          if(size>200000||end>ln&&/(?:=|<-)/.test(part))break;
          for(const c of part){
            if('[{('.includes(c))balance++;
            if(']})'.includes(c))balance--;
          }
          if(balance>0)continue;
          if(!balance&&end>ln){
            rows=parseRows(l.id,lines.slice(ln,end+1).join('\n').trim(),id);
            if(rows){ends?.set(id,end);ln=end;}
          }
          break;
        }
      }
      if(rows){dedent();top().body.push(rows);continue;}
      if (fx?.top && s.endsWith(');') && new RegExp(`^(${Object.values(fx.types ?? {}).map(esc).join('|')})\\s*[A-Za-z_]\\w*\\s*\\(`).test(s)) continue; // prototype
      if (fx) { // functions are read before skip rules, so "return 0;" inside a function is kept
        const types = fx.types ? Object.values(fx.types).map(esc).join('|') : '';
        const slots: Record<string, string> = { name: `(?<name>${IDENT})`, params: '(?<params>.*?)', type: `(?:${types})`, value: '(?<value>.+?)', args: '(?<args>.*)' };
        const match = (tpl: string) => s.match(new RegExp(`^${tplRegex(tpl, (k) => slots[k] ?? '.*?')}$`));
        const def = match(fx.def.open)?.groups;
        if (def && def.name !== 'main') {
          const pre = (fx.param ?? '{name}').split('{name}')[0];
          const raw = def.params.trim();
          const params = !raw || raw === fx.noParams ? [] : raw.split(',').map((x) => (fx.param?.includes('{type}') && !fx.param.startsWith('{name}') ? /[A-Za-z_]\w*$/.exec(x.trim())?.[0] ?? '' : fx.param?.startsWith('{name}') ? x.trim().split(':')[0].trim() : x.trim().replace(pre, '')));
          if (params.some((x) => !/^[A-Za-z_]\w*$/.test(x)) || new Set(params).size !== params.length) throw new Error('Invalid or duplicate function parameter');
          dedent();
          const fn: Stmt = { id, kind: 'function', name: def.name, params, body: [] };
          top().body.push(fn); stack.push({ mode: fx.def.close ? 'brace' : 'indent', col, body: fn.body, fn: true }); continue;
        }
        if (!fx.def.close) dedent();
        if (stack.some((f) => f.fn)) {
          if (s === fx.returnVoid) { top().body.push({ id, kind: 'return' }); continue; }
          const r = match(fx.return)?.groups;
          if (r) { top().body.push({ id, kind: 'return', value: parseExpr(r.value, l) }); continue; }
        }
      }
      let skipped = false;
      if (!top().record) for (const k of C.skips) { const m = s.match(k.re); if (!m) continue; if (k.companion && !(m[1] && listNames.has(m[1]))) continue; if (!k.companion && m[1]) listNames.add(m[1]); skipped = true; break; }
      if (skipped) continue;
      if (fx && !C.rules.some((r) => r.re.test(s))) {
        const separator=l.id==='cpp'?'(?:\\.|::)':'\\.';
        const callable='(?<name>'+IDENT+'(?:'+separator+IDENT+')*)';
        const call=s.match(new RegExp('^'+tplRegex(fx.call,k=>k==='name'?callable:'(?<args>.*)')+'$'))?.groups;
        if (call) {
          const e = parseExpr(`${call.name}(${call.args})`, l);
          if (e.k === 'call') { dedent(); top().body.push({ id, kind: 'invoke', name: e.name, args: e.args }); continue; }
        }
      }
      const closeIf = () => {
        let popped: Frame | undefined;
        while (top().mode === 'indent' && top().col >= col && top().col >= 0) popped = stack.pop();
        if (!popped && top().mode === 'brace') popped = stack.pop();
        if (!popped?.ifStmt) throw new Error('"else" needs an if above it');
        return popped;
      };
      if (C.elseRe && C.elseRe.test(s)) { const f = closeIf(); f.ifStmt!.orelse = []; stack.push({ mode: f.mode, col: f.col, body: f.ifStmt!.orelse }); continue; }
      const em = C.elseifRe && s.match(C.elseifRe);
      if (em) {
        const f = closeIf(); const cond = parseExpr(em[C.elseifKeys.indexOf('cond') + 1], l);
        const nested: Extract<Stmt, { kind: 'if' }> = { id, kind: 'if', cond, body: [] }; f.ifStmt!.orelse = [nested];
        stack.push({ mode: f.mode, col: f.col, body: nested.body, ifStmt: nested }); continue;
      }
      while (top().mode === 'indent' && top().col >= col && top().col >= 0) stack.pop();
      let st: Stmt | undefined; let rule: Rule | undefined; let first: Error | undefined;
      const rules = top().record && l.id==='cpp' ? [...C.rules.filter(r=>r.def?.id==='member'),...C.rules] : C.rules;
      for (const r of rules) { // several templates can match a line; take the first that also parses
        const m = s.match(r.re); if (!m) continue;
        const f: Record<string, string> = {}; r.groups.forEach((g, i) => { f[g.key] ??= m[i + 1]; });
        try { st = build(r, f, id, l); rule = r; break; } catch (e) { first ??= e as Error; }
      }
      if (!st || !rule) throw first ?? new Error(`Not recognised in ${l.name}`);
      top().body.push(st);
      const t: Template | { close?: string } | undefined = rule.def ? rule.def.code : l.templates[rule.kind as keyof typeof l.templates];
      const mode = t?.close ? 'brace' : 'indent';
      if (st.kind === 'custom') { const b = rule.def?.args?.find((a) => a.kind === 'body'); if (b) stack.push({ mode, col, record: rule.def?.id === 'struct_def', body: st.bodies[b.name] }); }
      else if ('body' in st) stack.push({ mode, col, body: st.body, ifStmt: st.kind === 'if' ? st : undefined });
    } catch (e) { return { error: { line: ln + 1, msg: e instanceof Error ? e.message : 'Could not read this line' } }; }
  }
  return { prog: header ? root : normalise(root, l) };
}
