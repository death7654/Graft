import type { Expr, Stmt } from '../types';
import { subBlocks } from '../types/ast';
import { exprText } from './explain';
export const isConst = (e: Expr): boolean => e.k === 'num' || e.k === 'str' || (e.k === 'bin' && isConst(e.a) && isConst(e.b)) || (e.k === 'not' && isConst(e.a));
export interface Complexity { degree: number; time: string; space: string; loops: { id: string; text: string; grows: boolean }[] }
const SUP = ['', '', '²', '³', '⁴', '⁵'];

/** Static estimate: loops with a variable bound grow with the input (n); fixed-count loops are constant work. */
export function analyzeComplexity(prog: Stmt[]): Complexity {
  let degree = 0; let spaceGrows = false; const loops: Complexity['loops'] = [];
  const walk = (ss: Stmt[], d: number) => {
    for (const s of ss) {
      const loop = (text: string, grows: boolean, body: Stmt[]) => { const nd = d + (grows ? 1 : 0); degree = Math.max(degree, nd); loops.push({ id: s.id, text, grows }); walk(body, nd); };
      if (s.kind === 'repeat') loop(`repeat ${exprText(s.times)} times`, !isConst(s.times), s.body);
      else if (s.kind === 'for') loop(`for ${s.name} from ${exprText(s.from)} to ${exprText(s.to)}`, !(isConst(s.from) && isConst(s.to)), s.body);
      else if (s.kind === 'while') loop(`while ${exprText(s.cond)}`, !isConst(s.cond), s.body);
      else { subBlocks(s).forEach((b) => walk(b, d)); if (s.kind === 'push' && d > 0) spaceGrows = true; }
    }
  };
  walk(prog, 0);
  const time = degree === 0 ? 'O(1)' : degree === 1 ? 'O(n)' : `O(n${SUP[degree] ?? `^${degree}`})`;
  return { degree, time, space: spaceGrows ? 'O(n)' : 'O(1)', loops };
}
