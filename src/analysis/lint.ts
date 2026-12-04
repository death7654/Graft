import type { Expr, Stmt } from '../types';
import { subBlocks, walkExpr } from '../types/ast';
import { customRef } from '../languages/customInfo';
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
const vars = (e: Expr, f: (n: string) => void): void => walkExpr(e, (x) => { if (x.k === 'var') f(x.n); });
const divZero = (e: Expr): boolean => { let hit = false; walkExpr(e, (x) => { if (x.k === 'bin' && (x.op === '/' || x.op === '%') && cv(x.b) === 0) hit = true; }); return hit; };
const touches = (ss: Stmt[], names: Set<string>): boolean => ss.some((s) => (('name' in s && names.has(s.name)) || (s.kind === 'custom' && Object.values(s.fields).some((v) => names.has(v))) || subBlocks(s).some((b) => touches(b, names))));

/** Beginner-friendly static checks. Every issue says what is wrong and how to fix it. */
export function lint(prog: Stmt[]): { issues: Issue[]; score: number } {
  const issues: Issue[] = []; const defined = new Set<string>(); const read = new Set<string>(); const first = new Map<string, string>();
  const add = (id: string, sev: Issue['sev'], msg: string, fix: string) => issues.push({ id, sev, msg, fix });
  const use = (e: Expr, id: string) => {
    vars(e, (n) => { read.add(n); if (!defined.has(n) && !issues.some((i) => i.id === id && i.msg.includes(`"${n}"`))) add(id, 'error', `"${n}" is used before it has a value.`, `Add a "set ${n} to…" block above this one.`); });
    if (divZero(e)) add(id, 'error', 'This divides by zero.', 'Change the divisor to a non-zero value.');
  };
  const key = (x: Stmt) => JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v));
  const walk = (ss: Stmt[], depth: number, inLoop: boolean) => {
    ss.forEach((s, i) => {
      if (i >= 2 && s.kind !== 'break' && s.kind !== 'continue' && key(s) === key(ss[i - 1]) && key(s) === key(ss[i - 2])) add(s.id, 'tip', 'The same block appears three times in a row.', 'Wrap it in a repeat block instead.');
      let loop = inLoop;
      if (s.kind === 'set' || s.kind === 'push') { use(s.value, s.id); defined.add(s.name); if (!first.has(s.name)) first.set(s.name, s.id); }
      else if (s.kind === 'change') { use(s.value, s.id); read.add(s.name); if (!defined.has(s.name)) add(s.id, 'error', `"${s.name}" is changed before it has a value.`, `Add a "set ${s.name} to…" block above this one.`); }
      else if (s.kind === 'print') use(s.value, s.id);
      else if (s.kind === 'break' || s.kind === 'continue') { if (!inLoop) add(s.id, 'error', `"${s.kind}" only works inside a loop.`, 'Move it inside a repeat, for or while block.'); }
      else if (s.kind === 'custom') {
        Object.values(s.inputs).forEach((e) => use(e, s.id));
        const d = customRef(s.block)?.def; d?.defines?.forEach((x) => { const n = s.fields[x.arg]; if (n) { defined.add(n); if (!first.has(n)) first.set(n, s.id); read.add(n); } });
        if (!d) add(s.id, 'warn', `The block "${s.block}" comes from a language pack that is not loaded.`, 'Load that language pack, or delete the block.');
      }
      else if (s.kind === 'repeat') {
        use(s.times, s.id); const n = cv(s.times); loop = true;
        if (n !== null && n <= 0) add(s.id, 'warn', 'This loop never runs.', 'Use a count of 1 or more.');
        if (n !== null && n > 1000) add(s.id, 'tip', `Repeating ${n} times may be slow to step through.`, 'Try a smaller number while testing.');
      } else if (s.kind === 'for') {
        use(s.from, s.id); use(s.to, s.id); defined.add(s.name); read.add(s.name); loop = true;
        const a = cv(s.from), b = cv(s.to); if (a !== null && b !== null && a >= b) add(s.id, 'warn', 'This loop never runs.', 'Make the end number bigger than the start number.');
      } else if (s.kind === 'while') {
        use(s.cond, s.id); const c = cv(s.cond); loop = true;
        if (c !== null) { const hasBreak = JSON.stringify(s.body).includes('"kind":"break"'); if (!(c && hasBreak)) add(s.id, c ? 'error' : 'warn', c ? 'This loop never ends.' : 'This loop never runs.', c ? 'Use a condition that can become false, or add a break.' : 'Use a condition that can be true.'); }
        else { const used = new Set<string>(); vars(s.cond, (n) => used.add(n)); if (used.size && !touches(s.body, used) && !JSON.stringify(s.body).includes('"kind":"break"')) add(s.id, 'warn', `Nothing inside changes ${[...used].map((n) => `"${n}"`).join(', ')}, so this loop may never end.`, 'Change the variable in the condition inside the loop.'); }
      } else if (s.kind === 'if') { use(s.cond, s.id); const c = cv(s.cond); if (c !== null) add(s.id, 'warn', `The condition "${exprText(s.cond)}" is always ${c ? 'true' : 'false'}.`, 'Compare something that can change, like a variable.'); }
      if (s.kind === 'if' || s.kind === 'repeat' || s.kind === 'for' || s.kind === 'while') {
        if (!s.body.length) add(s.id, 'warn', `This ${s.kind === 'if' ? 'if' : 'loop'} has nothing inside it.`, 'Drag blocks into it, or remove it.');
        if (depth >= 2) add(s.id, 'tip', 'Deeply nested blocks are hard to read.', 'Split the work into smaller steps.');
        walk(s.body, depth + 1, loop);
        if (s.kind === 'if' && s.orelse) { if (!s.orelse.length) add(s.id, 'tip', 'The else part is empty.', 'Add blocks to it, or use a plain if.'); walk(s.orelse, depth + 1, loop); }
      } else if (s.kind === 'custom') subBlocks(s).forEach((b) => walk(b, depth + 1, loop));
    });
  };
  walk(prog, 0, false);
  first.forEach((id, n) => {
    if (n.length === 1) add(id, 'tip', `"${n}" does not say what it holds.`, 'Use a descriptive name, like total or count.');
    if (!read.has(n)) add(id, 'warn', `"${n}" is set but never used.`, 'Use it somewhere, or remove it.');
  });
  const score = Math.max(0, 100 - issues.reduce((t, i) => t + (i.sev === 'error' ? 20 : i.sev === 'warn' ? 10 : 3), 0));
  return { issues, score };
}
