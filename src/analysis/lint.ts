import type { Expr, Stmt } from '../types';
import { exprText } from './explain';
export interface Issue { id: string; sev: 'error' | 'warn' | 'tip'; msg: string; fix: string }
const cv = (e: Expr): number | null => {
  if (e.k === 'num') return e.v;
  if (e.k === 'not') { const a = cv(e.a); return a === null ? null : +!a; }
  if (e.k !== 'bin') return null;
  const a = cv(e.a), b = cv(e.b); if (a === null || b === null) return null;
  switch (e.op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return b ? Math.trunc(a / b) : null;
    case '%': return b ? a % b : null; case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b);
    case '!=': return +(a !== b); case 'and': return +(!!a && !!b); case 'or': return +(!!a || !!b); default: return +(a === b); }
};
const vars = (e: Expr, f: (n: string) => void): void => {
  if (e.k === 'var') f(e.n); else if (e.k === 'bin' || e.k === 'idx') { vars(e.a, f); vars(e.b, f); } else if (e.k === 'not' || e.k === 'len') vars(e.a, f);
};
const divZero = (e: Expr): boolean => (e.k === 'bin' && (((e.op === '/' || e.op === '%') && cv(e.b) === 0) || divZero(e.a) || divZero(e.b))) || ((e.k === 'not' || e.k === 'len') && divZero(e.a)) || (e.k === 'idx' && (divZero(e.a) || divZero(e.b)));
const touches = (ss: Stmt[], names: Set<string>): boolean => ss.some((s) => (('name' in s && names.has(s.name)) || ('body' in s && touches(s.body, names)) || (s.kind === 'if' && !!s.orelse && touches(s.orelse, names))));

/** Beginner-friendly static checks. Every issue says what is wrong and how to fix it. */
export function lint(prog: Stmt[]): { issues: Issue[]; score: number } {
  const issues: Issue[] = []; const defined = new Set<string>(); const read = new Set<string>(); const first = new Map<string, string>();
  const add = (id: string, sev: Issue['sev'], msg: string, fix: string) => issues.push({ id, sev, msg, fix });
  const use = (e: Expr, id: string) => {
    vars(e, (n) => { read.add(n); if (!defined.has(n) && !issues.some((i) => i.id === id && i.msg.includes(`"${n}"`))) add(id, 'error', `"${n}" is used before it has a value.`, `Add a "set ${n} to…" block above this one.`); });
    if (divZero(e)) add(id, 'error', 'This divides by zero.', 'Change the divisor to a non-zero value.');
  };
  const key = (x: Stmt) => JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v));
  const walk = (ss: Stmt[], depth: number) => {
    ss.forEach((s, i) => {
      if (i >= 2 && key(s) === key(ss[i - 1]) && key(s) === key(ss[i - 2])) add(s.id, 'tip', 'The same block appears three times in a row.', 'Wrap it in a repeat block instead.');
      if (s.kind === 'set' || s.kind === 'push') { use(s.value, s.id); defined.add(s.name); if (!first.has(s.name)) first.set(s.name, s.id); }
      else if (s.kind === 'change') { use(s.value, s.id); read.add(s.name); if (!defined.has(s.name)) add(s.id, 'error', `"${s.name}" is changed before it has a value.`, `Add a "set ${s.name} to…" block above this one.`); }
      else if (s.kind === 'print') use(s.value, s.id);
      else if (s.kind === 'repeat') {
        use(s.times, s.id); const n = cv(s.times);
        if (n !== null && n <= 0) add(s.id, 'warn', 'This loop never runs.', 'Use a count of 1 or more.');
        if (n !== null && n > 1000) add(s.id, 'tip', `Repeating ${n} times may be slow to step through.`, 'Try a smaller number while testing.');
      } else if (s.kind === 'for') {
        use(s.from, s.id); use(s.to, s.id); defined.add(s.name); read.add(s.name);
        const a = cv(s.from), b = cv(s.to); if (a !== null && b !== null && a >= b) add(s.id, 'warn', 'This loop never runs.', 'Make the end number bigger than the start number.');
      } else if (s.kind === 'while') {
        use(s.cond, s.id); const c = cv(s.cond);
        if (c !== null) add(s.id, c ? 'error' : 'warn', c ? 'This loop never ends.' : 'This loop never runs.', c ? 'Use a condition that can become false.' : 'Use a condition that can be true.');
        else { const used = new Set<string>(); vars(s.cond, (n) => used.add(n)); if (used.size && !touches(s.body, used)) add(s.id, 'warn', `Nothing inside changes ${[...used].map((n) => `"${n}"`).join(', ')}, so this loop may never end.`, 'Change the variable in the condition inside the loop.'); }
      } else { use(s.cond, s.id); const c = cv(s.cond); if (c !== null) add(s.id, 'warn', `The condition "${exprText(s.cond)}" is always ${c ? 'true' : 'false'}.`, 'Compare something that can change, like a variable.'); }
      if ('body' in s) {
        if (!s.body.length) add(s.id, 'warn', `This ${s.kind === 'if' ? 'if' : 'loop'} has nothing inside it.`, 'Drag blocks into it, or remove it.');
        if (depth >= 2) add(s.id, 'tip', 'Deeply nested blocks are hard to read.', 'Split the work into smaller steps.');
        walk(s.body, depth + 1);
        if (s.kind === 'if' && s.orelse) { if (!s.orelse.length) add(s.id, 'tip', 'The else part is empty.', 'Add blocks to it, or use a plain if.'); walk(s.orelse, depth + 1); }
      }
    });
  };
  walk(prog, 0);
  first.forEach((id, n) => {
    if (n.length === 1) add(id, 'tip', `"${n}" does not say what it holds.`, 'Use a descriptive name, like total or count.');
    if (!read.has(n)) add(id, 'warn', `"${n}" is set but never used.`, 'Use it somewhere, or remove it.');
  });
  const score = Math.max(0, 100 - issues.reduce((t, i) => t + (i.sev === 'error' ? 20 : i.sev === 'warn' ? 10 : 3), 0));
  return { issues, score };
}
