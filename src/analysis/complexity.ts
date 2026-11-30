import type { Expr, Stmt } from '../types';
import { exprText } from './explain';
export const isConst = (e: Expr): boolean => e.k === 'num' || (e.k === 'bin' && isConst(e.a) && isConst(e.b));
export interface Complexity { degree: number; time: string; space: string; loops: { id: string; text: string; grows: boolean }[] }
const SUP = ['', '', '²', '³', '⁴', '⁵'];

/** Static estimate: loops with a variable bound grow with the input (n); fixed-count loops are constant work. */
export function analyzeComplexity(prog: Stmt[]): Complexity {
  let degree = 0; let spaceGrows = false; const loops: Complexity['loops'] = [];
  const walk = (ss: Stmt[], d: number) => {
    for (const s of ss) {
      if (s.kind === 'repeat') {
        const grows = !isConst(s.times); const nd = d + (grows ? 1 : 0);
        degree = Math.max(degree, nd); loops.push({ id: s.id, text: `repeat ${exprText(s.times)} times`, grows }); walk(s.body, nd);
      } else if (s.kind === 'if') walk(s.body, d);
      else if (s.kind === 'push' && d > 0) spaceGrows = true;
    }
  };
  walk(prog, 0);
  const time = degree === 0 ? 'O(1)' : degree === 1 ? 'O(n)' : `O(n${SUP[degree] ?? `^${degree}`})`;
  return { degree, time, space: spaceGrows ? 'O(n)' : 'O(1)', loops };
}
