import type { Expr, LanguageConfigJSON, Stmt, StmtKind, Template } from '../types';
const LEVELS = [['or'], ['and'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
const WORD: Record<string, string> = { '||': 'or', or: 'or', '&&': 'and', and: 'and' };
const TOKEN = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\d+|[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||[-+*/%<>()!\[\].,]/g;

/** Language-neutral expression reader: accepts && / and, || / or, ! / not, len(x) / x.length and x[i]. */
function parseExpr(src: string): Expr {
  const bad = src.replace(TOKEN, '').trim(); if (bad) throw new Error(`Unexpected "${bad[0]}"`);
  const t = src.match(TOKEN) ?? []; let i = 0;
  const lvl = (n: number): Expr => {
    if (n === LEVELS.length) return unary();
    let a = lvl(n + 1);
    while (i < t.length && LEVELS[n].includes(WORD[t[i]] ?? t[i])) { const op = WORD[t[i]] ?? t[i]; i++; a = { k: 'bin', op, a, b: lvl(n + 1) }; }
    return a;
  };
  const unary = (): Expr => { if (t[i] === '!' || t[i] === 'not') { i++; return { k: 'not', a: unary() }; } return postfix(); };
  const postfix = (): Expr => {
    let e = atom();
    for (;;) {
      if (t[i] === '[') { i++; const b = lvl(0); if (t[i++] !== ']') throw new Error('Missing a closing ]'); e = { k: 'idx', a: e, b }; }
      else if (t[i] === '.' && t[i + 1] === 'length') { i += 2; e = { k: 'len', a: e }; }
      else return e;
    }
  };
  const atom = (): Expr => {
    const x = t[i++];
    if (x === undefined) throw new Error('The expression is unfinished');
    if (x === '(') { const e = lvl(0); if (t[i++] !== ')') throw new Error('Missing a closing )'); return e; }
    if (/^\d+$/.test(x)) return { k: 'num', v: +x };
    if (x[0] === '"' || x[0] === "'") return { k: 'str', v: x.slice(1, -1).replace(/\\(.)/g, '$1') };
    if (/^(true|True)$/.test(x)) return { k: 'num', v: 1 };
    if (/^(false|False)$/.test(x)) return { k: 'num', v: 0 };
    if (x === 'len' && t[i] === '(') { i++; const a = lvl(0); if (t[i++] !== ')') throw new Error('Missing a closing )'); return { k: 'len', a }; }
    if (/^[A-Za-z_]/.test(x)) return { k: 'var', n: x };
    throw new Error(`Unexpected "${x}"`);
  };
  const e = lvl(0);
  if (i < t.length) throw new Error(`Unexpected "${t[i]}"`);
  return e;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function compile(open: string) {
  const keys: string[] = [];
  const src = esc(open).replace(/\\\{(\w+)\\\}/g, (_, k: string) => { keys.push(k); return k === 'name' ? '([A-Za-z_]\\w*)' : '(.+?)'; });
  return { re: new RegExp(`^${src}$`), keys };
}

const build = (kind: StmtKind, f: Record<string, string>, id: string): Stmt => {
  switch (kind) {
    case 'set': return { id, kind, name: f.name, value: parseExpr(f.value) };
    case 'change': return { id, kind, name: f.name, value: parseExpr(f.value) };
    case 'push': return { id, kind, name: f.name, value: parseExpr(f.value) };
    case 'print': return { id, kind, value: parseExpr(f.value) };
    case 'repeat': return { id, kind, times: parseExpr(f.times), body: [] };
    case 'while': return { id, kind, cond: parseExpr(f.cond), body: [] };
    case 'for': return { id, kind, name: f.name, from: parseExpr(f.from), to: parseExpr(f.to), body: [] };
    case 'if': return { id, kind, cond: parseExpr(f.cond), body: [] };
  }
};

/** Reads code written in the active language back into the neutral program (the inverse of generate()). */
export function parseCode(text: string, l: LanguageConfigJSON): { prog?: Stmt[]; error?: { line: number; msg: string } } {
  const rules = (Object.entries(l.templates) as [StmtKind, Template][]).map(([kind, t]) => ({ kind, ...compile(t.open) }));
  const closers = new Set(Object.values(l.templates).map((t) => t?.close).filter(Boolean));
  const elseLine = l.templates.if?.else?.trim();
  const root: Stmt[] = []; const stack: { depth: number; body: Stmt[] }[] = [{ depth: -1, body: root }];
  const lines = text.split('\n');
  for (let ln = 0; ln < lines.length; ln++) {
    const raw = lines[ln].replace(/\t/g, l.indent); const s = raw.trim();
    if (!s || s.startsWith('//') || s.startsWith('#') || closers.has(s)) continue;
    const depth = Math.floor((raw.length - raw.trimStart().length) / l.indent.length);
    try {
      if (elseLine && s === elseLine) {
        while (stack[stack.length - 1].depth >= depth) stack.pop();
        const prev = stack[stack.length - 1].body.at(-1);
        if (!prev || prev.kind !== 'if') throw new Error('"else" needs an if above it');
        prev.orelse = []; stack.push({ depth, body: prev.orelse }); continue;
      }
      const id = `L${ln + 1}`; let st: Stmt | undefined; let first: Error | undefined;
      for (const r of rules) { // several templates can match a line (e.g. range(a) vs range(a, b)); take the first that also parses
        const m = s.match(r.re); if (!m) continue;
        const f: Record<string, string> = {}; r.keys.forEach((k, i) => { f[k] = m[i + 1]; });
        try { st = build(r.kind, f, id); break; } catch (e) { first ??= e as Error; }
      }
      if (!st) throw first ?? new Error(`Not recognised in ${l.name}`);
      while (stack[stack.length - 1].depth >= depth) stack.pop();
      stack[stack.length - 1].body.push(st);
      if ('body' in st) stack.push({ depth, body: st.body });
    } catch (e) { return { error: { line: ln + 1, msg: e instanceof Error ? e.message : 'Could not read this line' } }; }
  }
  return { prog: root };
}
