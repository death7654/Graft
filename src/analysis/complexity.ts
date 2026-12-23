import type { Expr, Stmt } from '../types';
import { exprsOf, subBlocks, walkExpr, walkStmts } from '../types/ast';
import { exprText } from './explain';

export const isConst = (e: Expr): boolean => e.k === 'num' || e.k === 'str' || (e.k === 'bin' && isConst(e.a) && isConst(e.b)) || (e.k === 'not' && isConst(e.a));
export interface Complexity { degree: number; log: number; exp: number; unknown: boolean; time: string; space: string; loops: { id: string; text: string; grows: boolean }[] }

/** Work of the form n^p · log^l n, or e^n when e > 1. */
interface Cost { p: number; l: number; e: number; u?: boolean }
const ONE: Cost = { p: 0, l: 0, e: 0 }; const N: Cost = { p: 1, l: 0, e: 0 }; const LOG: Cost = { p: 0, l: 1, e: 0 };
const max = (a: Cost, b: Cost): Cost => {
  const top = a.e !== b.e ? (a.e > b.e ? a : b) : a.p !== b.p ? (a.p > b.p ? a : b) : a.l >= b.l ? a : b;
  return { ...top, u: a.u || b.u };
};
const times = (a: Cost, b: Cost): Cost => ({ p: a.p + b.p, l: a.l + b.l, e: Math.max(a.e, b.e), u: a.u || b.u });

const SUP: Record<string, string> = { '2': '²', '3': '³', '4': '⁴', '5': '⁵' };
const big = (c: Cost) => {
  if (c.u) return 'Unknown';
  if (c.e) return `O(${c.e}ⁿ)`;
  const n = c.p === 0 ? '' : c.p === 0.5 ? '√n' : c.p === 1 ? 'n' : `n${SUP[c.p] ?? `^${c.p}`}`;
  const log = c.l === 0 ? '' : c.l === 1 ? 'log n' : `log${SUP[c.l] ?? `^${c.l}`} n`;
  return `O(${[n, log].filter(Boolean).join(' ') || '1'})`;
};

const vars = (e: Expr) => { const out: string[] = []; walkExpr(e, (x) => { if (x.k === 'var') out.push(x.n); }); return out; };
const has = (e: Expr, test: (x: Expr) => boolean) => { let hit = false; walkExpr(e, (x) => { if (test(x)) hit = true; }); return hit; };
/** The constant in `x * k`, `x / k` or `x + x`, if the expression scales a value. */
const factor = (e: Expr): number => {
  let k = 0;
  walkExpr(e, (x) => {
    if (x.k !== 'bin') return;
    if ((x.op === '/' || x.op === '*') && x.b.k === 'num' && x.b.v > 1) k = x.b.v;
    if (x.op === '*' && x.a.k === 'num' && x.a.v > 1) k = x.a.v;
    if (x.op === '+' && x.a.k === 'var' && x.b.k === 'var' && x.a.n === x.b.n) k = 2;
  });
  return k;
};

/** How a while loop's condition variables move: by scaling or halving, or one step at a time. */
function whileCost(cond: Expr, body: Stmt[]): Cost {
  const watched = vars(cond); const sets = new Map<string, Expr[]>(); let stepped = false;
  walkStmts(body, (s) => {
    if (s.kind === 'set') sets.set(s.name, [...(sets.get(s.name) ?? []), s.value]);
    if (s.kind === 'change' && watched.includes(s.name)) stepped = true;
  });
  const halved = (name: string) => (sets.get(name) ?? []).some((e) => factor(e) > 0);
  const moves = watched.flatMap((w) => (sets.get(w) ?? []).map((e) => ({ w, e })));
  // binary search: lo = mid + 1 or hi = mid, where mid is itself a division
  if (moves.some(({ e }) => factor(e) > 0 || vars(e).some(halved))) return LOG;
  if (has(cond, (x) => x.k === 'bin' && x.op === '*' && x.a.k === 'var' && x.b.k === 'var' && x.a.n === x.b.n) && stepped) return { ...ONE, p: 0.5 };
  return N;
}

export function analyzeComplexity(prog: Stmt[]): Complexity {
  const fns = new Map<string, Extract<Stmt, { kind: 'function' }>>();
  walkStmts(prog, (s) => { if (s.kind === 'function') fns.set(s.name, s); });
  const memo = new Map<string, { time: Cost; space: Cost }>(); const active = new Set<string>();
  const loops: Complexity['loops'] = []; const seen = new Set<string>();
  const note = (id: string, text: string, grows: boolean) => { if (!seen.has(id)) { seen.add(id); loops.push({ id, text, grows }); } };

  const block = (ss: Stmt[], self: string, fixed: Set<string>): { time: Cost; space: Cost } => {
    let time = ONE; let space = ONE;
    const add = (r: { time: Cost; space: Cost }, k: Cost = ONE) => { time = max(time, times(k, r.time)); space = max(space, r.space); };
    const constant = (e: Expr) => isConst(e) || (e.k === 'var' && fixed.has(e.n));
    for (const s of ss) {
      if (s.kind === 'function') continue; // counted where it is called
      exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'call' && x.name !== self) add(call(x.name)); }));
      if (s.kind === 'invoke' && s.name !== self) add(call(s.name));
      if (s.kind === 'repeat' || s.kind === 'for' || s.kind === 'while') {
        let k = ONE; let text = ''; let inner = fixed;
        if (s.kind === 'repeat') { if (!constant(s.times)) k = N; text = `repeat ${exprText(s.times)} times`; }
        else if (s.kind === 'for') {
          const window = s.to.k === 'bin' && s.to.op === '+' && s.to.a.k === 'var' && s.from.k === 'var' && s.to.a.n === s.from.n && isConst(s.to.b);
          if (!(window || (constant(s.from) && constant(s.to)))) k = N; else inner = new Set([...fixed, s.name]);
          text = `for ${s.name} from ${exprText(s.from)} to ${exprText(s.to)}`;
        } else { if (!isConst(s.cond)) k = whileCost(s.cond, s.body); else if (!s.body.some((x) => x.kind === 'break')) k = N; text = `while ${exprText(s.cond)}`; }
        note(s.id, text, k !== ONE);
        const r = block(s.body, self, inner);
        time = max(time, times(k, r.time));
        let pushes = false; walkStmts(s.body, (x) => { if (x.kind === 'push') pushes = true; });
        space = max(space, pushes ? times(k, r.space.p || r.space.l ? r.space : ONE) : r.space);
      } else subBlocks(s).forEach((b) => add(block(b, self, fixed)));
    }
    return { time, space };
  };

  /** Most self-calls made on any one path, and whether one sits inside a loop. */
  const selfCalls = (ss: Stmt[], name: string): { k: number; looped: boolean; args: Expr[] } => {
    let k = 0; let looped = false; const args: Expr[] = [];
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      if (s.kind === 'invoke' && s.name === name) { k++; args.push(...s.args); }
      exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'call' && x.name === name) { k++; args.push(...x.args); } }));
      if (s.kind === 'if') {
        const a = selfCalls(s.body, name); const b = selfCalls(s.orelse ?? [], name);
        looped ||= a.looped || b.looped; args.push(...a.args, ...b.args);
        if (s.body[s.body.length - 1]?.kind === 'return') { // the rest runs only when this branch does not
          const rest = selfCalls(ss.slice(i + 1), name);
          return { k: k + Math.max(a.k, b.k + rest.k), looped: looped || rest.looped, args: [...args, ...rest.args] };
        }
        k += Math.max(a.k, b.k);
      } else subBlocks(s).forEach((body) => { const r = selfCalls(body, name); if (r.k) looped = true; k += r.k; args.push(...r.args); });
      if (s.kind === 'return') break;
    }
    return { k, looped, args };
  };

  function call(name: string): { time: Cost; space: Cost } {
    const known = memo.get(name); if (known) return known;
    const fn = fns.get(name);
    if (!fn) return { time: ONE, space: ONE };
    if (active.has(name)) return { time: { ...ONE, u: true }, space: ONE }; // functions calling each other
    active.add(name);
    const body = block(fn.body, name, new Set());
    const { k, looped, args } = selfCalls(fn.body, name);
    let out = body;
    if (k) {
      const halves = new Map<string, number>();
      walkStmts(fn.body, (s) => { if (s.kind === 'set' && factor(s.value)) halves.set(s.name, factor(s.value)); });
      let b = 0;
      args.forEach((a) => { b ||= factor(a) || vars(a).map((v) => halves.get(v) ?? 0).find(Boolean) || 0; });
      let time: Cost; let depth: Cost;
      if (looped) { time = { ...ONE, u: true }; depth = N; }
      else if (!b) { depth = N; time = k === 1 ? times(N, body.time) : { ...ONE, e: k }; }
      else {
        depth = LOG; const crit = Math.round((Math.log(k) / Math.log(b)) * 100) / 100; const d = body.time.p;
        time = d > crit ? body.time : d === crit ? times(body.time, LOG) : { ...ONE, p: crit };
      }
      out = { time, space: max(body.space, depth) };
      note(fn.id, `${name}() calls itself${k > 1 ? ` ${k} times` : ''}`, true);
    }
    active.delete(name); memo.set(name, out);
    return out;
  }

  const { time, space } = block(prog, '', new Set());
  return { degree: time.p, log: time.l, exp: time.e, unknown: !!time.u, time: big(time), space: big(space), loops };
}
