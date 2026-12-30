import type {Expr} from '../types';

// Parser-local provenance. Keep synthesized defaults out of serialized programs,
// fingerprints and the set of editable source tokens.
type Origin='loopStart'|'negation'|'indexBase';
const origins=new WeakMap<Expr,Origin>();
export function implicitNumber(v:number,origin:Origin):Expr {
  const expr:Expr={k:'num',v};
  origins.set(expr,origin);
  return expr;
}
export const implicitOrigin=(expr:Expr)=>origins.get(expr);
export function implicitLoopStart():Expr {
  return implicitNumber(0,'loopStart');
}
