import type { Expr, Stmt } from '../types';
export const exprText = (e: Expr, top = true): string => {
  if (e.k === 'num') return String(e.v);
  if (e.k === 'var') return e.n;
  const s = `${exprText(e.a, false)} ${e.op} ${exprText(e.b, false)}`;
  return top ? s : `(${s})`;
};
export interface Line { id: string; depth: number; text: string }
export interface Concept { name: string; desc: string }

/** Plain-English walkthrough of the program, one line per block. */
export function explain(prog: Stmt[]): { items: Line[]; concepts: Concept[] } {
  const items: Line[] = []; const has = new Set<string>();
  const walk = (ss: Stmt[], depth: number) => {
    for (const s of ss) {
      const add = (text: string) => items.push({ id: s.id, depth, text });
      const hasOp = (e: Expr) => e.k === 'bin' && has.add('expr');
      switch (s.kind) {
        case 'set': has.add('var'); hasOp(s.value); add(`Store ${exprText(s.value)} in a variable called "${s.name}".`); break;
        case 'push': has.add('list'); hasOp(s.value); add(`Add ${exprText(s.value)} to the list "${s.name}".`); break;
        case 'print': hasOp(s.value); add(`Show ${exprText(s.value)} in the console.`); break;
        case 'repeat': has.add('loop'); add(`Repeat the steps inside ${exprText(s.times)} times.`); break;
        case 'if': has.add('cond'); hasOp(s.cond); add(`Only if ${exprText(s.cond)} is true, run the steps inside.`); break;
      }
      if ('body' in s) walk(s.body, depth + 1);
    }
  };
  walk(prog, 0);
  const defs: Record<string, Concept> = {
    var: { name: 'Variable', desc: 'A named box that holds a value. The value can change while the program runs.' },
    loop: { name: 'Loop', desc: 'Repeats steps so you do not have to write them again and again.' },
    cond: { name: 'Conditional', desc: 'Chooses whether to run some steps, based on a true or false test.' },
    list: { name: 'List', desc: 'Holds many values in order. It lives in the heap, and the variable stores its address.' },
    expr: { name: 'Expression', desc: 'A calculation that produces a value, like total + 2.' },
  };
  return { items, concepts: ['var', 'expr', 'loop', 'cond', 'list'].filter((k) => has.has(k)).map((k) => defs[k]) };
}
