/** UDF expression <-> language-neutral program. No target language is involved. */
import type { Expr as UdfExpr, UdfDefinition } from '../../types/udf';
import type { Expr, Stmt } from '../../types';
import { UdfError } from './errors';
import { parseExpr, walk } from './expr';

export type FunctionStmt = Extract<Stmt, { kind: 'function' }>;

const OPS: Record<string, string> = { '||': 'or', '&&': 'and' };
const COMPARE = ['==', '!=', '<', '<=', '>', '>=', 'and', 'or'];

/** `known` says whether a called name exists; anything else has no block version. */
function toNeutral(e: UdfExpr, known: (name: string) => boolean): Expr {
  const go = (x: UdfExpr) => toNeutral(x, known);
  switch (e.t) {
    case 'num': return { k: 'num', v: e.v };
    case 'str': return { k: 'str', v: e.v };
    case 'bool': return { k: 'num', v: e.v ? 1 : 0 };
    case 'var': return { k: 'var', n: e.name };
    case 'null': throw new UdfError('type', '"null" has no block version');
    case 'un': {
      const a = go(e.e);
      if (e.op === '!') return { k: 'not', a };
      return a.k === 'num' ? { k: 'num', v: -a.v } : { k: 'bin', op: '-', a: { k: 'num', v: 0 }, b: a };
    }
    case 'bin': return { k: 'bin', op: OPS[e.op] ?? e.op, a: go(e.l), b: go(e.r) };
    case 'call': {
      if (e.name === 'if') throw new UdfError('parse', 'if() can only be the whole result, or a whole branch of another if()');
      if (known(e.name)) return { k: 'call', name: e.name, args: e.args.map(go) };
      if (e.name === 'len' && e.args.length === 1) return { k: 'len', a: go(e.args[0]) };
      throw new UdfError('unknown', `"${e.name}()" has no block version; define it as a function first`);
    }
  }
}

/** Turns a UDF into an ordinary function statement. `if(c, a, b)` as the result becomes if/else with returns. */
export function udfToFunction(udf: Pick<UdfDefinition, 'name' | 'params' | 'body'>, isKnown: (name: string) => boolean = () => false): FunctionStmt {
  let n = 0;
  const id = () => `udf:${udf.name}:${n++}`;
  const known = (name: string) => name === udf.name || isKnown(name);
  const result = (e: UdfExpr): Stmt[] => {
    if (e.t !== 'call' || e.name !== 'if') return [{ id: id(), kind: 'return', value: toNeutral(e, known) }];
    if (e.args.length !== 3) throw new UdfError('arity', 'if() expects 3 arguments (cond, then, else)');
    let cond = toNeutral(e.args[0], known);
    // typed languages need a real condition, not a number
    if (cond.k !== 'not' && !(cond.k === 'bin' && COMPARE.includes(cond.op))) cond = { k: 'bin', op: '!=', a: cond, b: { k: 'num', v: 0 } };
    return [{ id: id(), kind: 'if', cond, body: result(e.args[1]), orelse: result(e.args[2]) }];
  };
  const fnId = id();
  return { id: fnId, kind: 'function', name: udf.name, params: [...udf.params], body: result(parseExpr(udf.body)) };
}

export const calledNames = (body: string): string[] => {
  const out = new Set<string>();
  walk(parseExpr(body), (e) => { if (e.t === 'call' && e.name !== 'if') out.add(e.name); });
  return [...out];
};

/**
 * The function for `name` plus every registry function it calls, callees first.
 * Handles recursion and mutual recursion. Functions already `defined` elsewhere are not rebuilt.
 */
export function udfWithDependencies(
  name: string,
  lookup: (name: string) => Pick<UdfDefinition, 'name' | 'params' | 'body'> | undefined,
  defined: ReadonlySet<string> = new Set(),
): FunctionStmt[] {
  const out: FunctionStmt[] = []; const seen = new Set<string>();
  const known = (n: string) => defined.has(n) || !!lookup(n);
  const visit = (n: string) => {
    const udf = lookup(n);
    if (!udf || seen.has(n) || (n !== name && defined.has(n))) return;
    seen.add(n);
    calledNames(udf.body).forEach(visit);
    out.push(udfToFunction(udf, known));
  };
  visit(name);
  return out;
}

/* ---------- call arguments typed into a block's text field ---------- */
const PREC: Record<string, number> = { or: 1, and: 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
const SYMBOL: Record<string, string> = { or: '||', and: '&&' };

/** Writes a neutral expression in the same notation the function panel reads. */
export function formatExpr(e: Expr, min = 0): string {
  switch (e.k) {
    case 'num': return String(e.v);
    case 'str': return JSON.stringify(e.v);
    case 'var': return e.n;
    case 'not': return `!${formatExpr(e.a, 7)}`;
    case 'len': return `len(${formatExpr(e.a)})`;
    case 'call': return `${e.name}(${e.args.map((a) => formatExpr(a)).join(', ')})`;
    case 'bin': {
      const p = PREC[e.op] ?? 5;
      const text = `${formatExpr(e.a, p)} ${SYMBOL[e.op] ?? e.op} ${formatExpr(e.b, p + 1)}`;
      return p < min ? `(${text})` : text;
    }
    default: return '0'; // list items and pack blocks cannot be written in a text field
  }
}

export const formatArgs = (args: Expr[]) => args.map((a) => formatExpr(a)).join(', ');

export function parseArgs(raw0: string): Expr[] {
  const raw = raw0.trim();
  if (!raw) return [];
  try {
    const call = parseExpr(`f(${raw})`);
    if (call.t === 'call') return call.args.map((a) => toNeutral(a, () => true));
  } catch { /* not this notation (e.g. nums[0]): keep the text as written */ }
  return raw.split(',').map((v): Expr => ({ k: 'var', n: v.trim() }));
}
