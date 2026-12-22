import type { Expr, Stmt } from '../types';
import { customText } from '../languages/customInfo';
import { subBlocks } from '../types/ast';
export const exprText = (e: Expr, top = true): string => {
  switch (e.k) {
    case 'num': return String(e.v);
    case 'str': return JSON.stringify(e.v);
    case 'var': return e.n;
    case 'not': return `not ${exprText(e.a, false)}`;
    case 'len': return `length of ${exprText(e.a, false)}`;
    case 'idx': return `item ${exprText(e.b, false)} of ${exprText(e.a, false)}`;
    case 'bin': { const s = `${exprText(e.a, false)} ${e.op} ${exprText(e.b, false)}`; return top ? s : `(${s})`; }
    case 'custom': return customText(e.block, e.fields, e.inputs, (x) => exprText(x, false));
    case 'call': return `${e.name}(${e.args.map((a) => exprText(a, false)).join(', ')})`;
  }
};
export interface Line { id: string; depth: number; text: string }
export interface Concept { name: string; desc: string }

const usesOp = (e: Expr): boolean => e.k === 'bin' || e.k === 'not' || e.k === 'len' || e.k === 'idx' || e.k === 'custom';
const hasStr = (e: Expr): boolean => e.k === 'str' || (e.k === 'custom' && Object.values(e.inputs).some(hasStr)) || (e.k === 'bin' && (hasStr(e.a) || hasStr(e.b))) || ((e.k === 'not' || e.k === 'len') && hasStr(e.a)) || (e.k === 'idx' && (hasStr(e.a) || hasStr(e.b)));

/** Plain-English walkthrough of the program, one line per block. */
export function explain(prog: Stmt[]): { items: Line[]; concepts: Concept[] } {
  const items: Line[] = []; const has = new Set<string>();
  const walk = (ss: Stmt[], depth: number) => {
    for (const s of ss) {
      const add = (text: string, d = depth) => items.push({ id: s.id, depth: d, text });
      const look = (...es: Expr[]) => es.forEach((e) => { if (usesOp(e)) has.add('expr'); if (hasStr(e)) has.add('str'); if (e.k === 'idx' || e.k === 'len') has.add('list'); });
      switch (s.kind) {
        case 'set': has.add('var'); look(s.value); add(`Store ${exprText(s.value)} in a variable called "${s.name}".`); break;
        case 'change': has.add('var'); look(s.value); add(`Change "${s.name}" by adding ${exprText(s.value)} to it.`); break;
        case 'push': has.add('list'); look(s.value); add(`Add ${exprText(s.value)} to the list "${s.name}".`); break;
        case 'print': look(s.value); add(`Show ${exprText(s.value)} in the console.`); break;
        case 'repeat': has.add('loop'); look(s.times); add(`Repeat the steps inside ${exprText(s.times)} times.`); break;
        case 'for': has.add('loop'); has.add('var'); look(s.from, s.to); add(`Count "${s.name}" from ${exprText(s.from)} up to (but not including) ${exprText(s.to)}, running the steps inside each time.`); break;
        case 'while': has.add('loop'); has.add('cond'); look(s.cond); add(`Keep running the steps inside for as long as ${exprText(s.cond)} is true.`); break;
        case 'if': has.add('cond'); look(s.cond); add(`Only if ${exprText(s.cond)} is true, run the steps inside.`); break;
        case 'break': has.add('loop'); add('Leave the loop right away.'); break;
        case 'continue': has.add('loop'); add('Skip the rest of this round and start the next one.'); break;
        case 'custom': look(...Object.values(s.inputs)); add(`Language block: ${customText(s.block, s.fields, s.inputs, (x) => exprText(x, false))}.`); break;
        case 'function': has.add('function'); add(`Define function ${s.name} with ${s.params.length} parameter(s).`); break;
        case 'return': if (s.value) look(s.value); add('Return a value from this function.'); break;
        case 'invoke': look(...s.args); add(`Call function ${s.name}().`); break;
      }
      if (s.kind === 'if') { walk(s.body, depth + 1); if (s.orelse?.length) { add('Otherwise, run these steps instead:'); walk(s.orelse, depth + 1); } }
      else subBlocks(s).forEach((b) => walk(b, depth + 1));
    }
  };
  walk(prog, 0);
  const defs: Record<string, Concept> = {
    var: { name: 'Variable', desc: 'A named box that holds a value. The value can change while the program runs.' },
    str: { name: 'String', desc: 'Text in quotes. Adding two strings joins them together.' },
    loop: { name: 'Loop', desc: 'Repeats steps so you do not have to write them again and again. A while loop stops only when its test turns false.' },
    cond: { name: 'Conditional', desc: 'Chooses whether to run some steps, based on a true or false test. Use else for the other case.' },
    list: { name: 'List', desc: 'Holds many values in order. It lives in the heap, and the variable stores its address.' },
    function: { name: 'Function', desc: 'A reusable group of instructions that can accept inputs and return a result.' },
    expr: { name: 'Expression', desc: 'A calculation that produces a value, like total + 2, or a test like a < b and b < c.' },
  };
  return { items, concepts: ['var', 'str', 'expr', 'loop', 'cond', 'list', 'function'].filter((k) => has.has(k)).map((k) => defs[k]) };
}
