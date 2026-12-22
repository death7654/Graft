import type { Expr, Stmt } from './index';

/** Every statement list nested directly inside a statement. */
export const subBlocks = (s: Stmt): Stmt[][] => {
  if (s.kind === 'custom') return Object.values(s.bodies);
  if (s.kind === 'function') return [s.body];
  if (s.kind === 'if') return s.orelse ? [s.body, s.orelse] : [s.body];
  if ('body' in s) return [s.body];
  return [];
};

/** Every expression a statement owns directly (not those of its nested statements). */
export const exprsOf = (s: Stmt): Expr[] => {
  switch (s.kind) {
    case 'set': case 'change': case 'push': case 'print': return [s.value];
    case 'repeat': return [s.times];
    case 'for': return [s.from, s.to];
    case 'while': case 'if': return [s.cond];
    case 'custom': return Object.values(s.inputs);
    case 'return': return s.value ? [s.value] : [];
    case 'invoke': return s.args;
    default: return [];
  }
};

export const subExprs = (e: Expr): Expr[] => {
  switch (e.k) {
    case 'bin': case 'idx': return [e.a, e.b];
    case 'not': case 'len': return [e.a];
    case 'custom': return Object.values(e.inputs);
    case 'call': return e.args;
    default: return [];
  }
};

export const walkExpr = (e: Expr, f: (e: Expr) => void): void => { f(e); subExprs(e).forEach((c) => walkExpr(c, f)); };
export const walkStmts = (ss: Stmt[], f: (s: Stmt, depth: number) => void, depth = 0): void => {
  for (const s of ss) { f(s, depth); subBlocks(s).forEach((b) => walkStmts(b, f, depth + 1)); }
};

export const readsVar = (e: Expr, name: string): boolean => { let hit = false; walkExpr(e, (x) => { if (x.k === 'var' && x.n === name) hit = true; }); return hit; };
/** True when any expression anywhere inside `ss` reads the variable. */
export const usesVar = (ss: Stmt[], name: string): boolean => { let hit = false; walkStmts(ss, (s) => { if (exprsOf(s).some((e) => readsVar(e, name))) hit = true; }); return hit; };
