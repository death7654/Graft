import type { Expr, LanguageConfigJSON, Stmt, StmtKind, Template } from '../types';
const LEVELS = [['==', '<', '>'], ['+', '-'], ['*', '/', '%']];

function parseExpr(src: string): Expr {
  const t = src.match(/\d+|[A-Za-z_]\w*|==|[-+*/%<>()]/g) ?? []; let i = 0;
  const atom = (): Expr => {
    const x = t[i++];
    if (x === undefined) throw new Error('The expression is unfinished');
    if (x === '(') { const e = lvl(0); if (t[i++] !== ')') throw new Error('Missing a closing )'); return e; }
    if (/^\d+$/.test(x)) return { k: 'num', v: +x };
    if (/^[A-Za-z_]/.test(x)) return { k: 'var', n: x };
    throw new Error(`Unexpected "${x}"`);
  };
  const lvl = (n: number): Expr => {
    if (n === 3) return atom();
    let a = lvl(n + 1);
    while (i < t.length && LEVELS[n].includes(t[i])) { const op = t[i++]; a = { k: 'bin', op, a, b: lvl(n + 1) }; }
    return a;
  };
  const e = lvl(0);
  if (i < t.length) throw new Error(`Unexpected "${t[i]}"`);
  return e;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function compile(open: string) {
  const keys: string[] = [];
  const src = esc(open).replace(/\\\{(\w+)\\\}/g, (_, k: string) => { keys.push(k); return k === 'name' ? '([A-Za-z_]\\w*)' : '(.+)'; });
  return { re: new RegExp(`^${src}$`), keys };
}

/** Reads code written in the active language back into the neutral program (the inverse of generate()). */
export function parseCode(text: string, l: LanguageConfigJSON): { prog?: Stmt[]; error?: { line: number; msg: string } } {
  const rules = (Object.entries(l.templates) as [StmtKind, Template][]).map(([kind, t]) => ({ kind, ...compile(t.open) }));
  const closers = new Set(Object.values(l.templates).map((t) => t?.close).filter(Boolean));
  const root: Stmt[] = []; const stack: { depth: number; body: Stmt[] }[] = [{ depth: -1, body: root }];
  const lines = text.split('\n');
  for (let ln = 0; ln < lines.length; ln++) {
    const raw = lines[ln].replace(/\t/g, l.indent); const s = raw.trim();
    if (!s || s.startsWith('//') || s.startsWith('#') || closers.has(s)) continue;
    const depth = Math.floor((raw.length - raw.trimStart().length) / l.indent.length);
    try {
      const r = rules.find((x) => x.re.test(s));
      if (!r) throw new Error(`Not recognised in ${l.name}`);
      const m = s.match(r.re)!; const f: Record<string, string> = {};
      r.keys.forEach((k, i) => { f[k] = m[i + 1]; });
      const id = `L${ln + 1}`; let st: Stmt;
      switch (r.kind) {
        case 'set': st = { id, kind: 'set', name: f.name, value: parseExpr(f.value) }; break;
        case 'push': st = { id, kind: 'push', name: f.name, value: parseExpr(f.value) }; break;
        case 'print': st = { id, kind: 'print', value: parseExpr(f.value) }; break;
        case 'repeat': st = { id, kind: 'repeat', times: parseExpr(f.times), body: [] }; break;
        case 'if': st = { id, kind: 'if', cond: parseExpr(f.cond), body: [] }; break;
      }
      while (stack[stack.length - 1].depth >= depth) stack.pop();
      stack[stack.length - 1].body.push(st);
      if ('body' in st) stack.push({ depth, body: st.body });
    } catch (e) { return { error: { line: ln + 1, msg: e instanceof Error ? e.message : 'Could not read this line' } }; }
  }
  return { prog: root };
}
