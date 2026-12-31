import type { Expr, Stmt } from '../types';
import { exprsOf, subBlocks, walkExpr, walkStmts } from '../types/ast';
import { exprText } from './explain';

export const isConst = (e: Expr): boolean => e.k === 'num' || e.k === 'str' || (e.k === 'bin' && isConst(e.a) && isConst(e.b)) || (e.k === 'not' && isConst(e.a));
export interface Complexity { degree: number; log: number; exp: number; unknown: boolean; time: string; space: string; loops: { id: string; text: string; grows: boolean }[] }

/** Polynomial and logarithmic factors, plus exponential growth. */
interface Cost { p: number; l: number; e: number; u?: boolean }
const ONE: Cost = { p: 0, l: 0, e: 0 }; const N: Cost = { p: 1, l: 0, e: 0 }; const LOG: Cost = { p: 0, l: 1, e: 0 };
const max = (a: Cost, b: Cost): Cost => {
  const top = a.e !== b.e ? (a.e > b.e ? a : b) : a.p !== b.p ? (a.p > b.p ? a : b) : a.l >= b.l ? a : b;
  return { ...top, u: a.u || b.u };
};
const times = (a: Cost, b: Cost): Cost => ({ p: a.p + b.p, l: a.l + b.l, e: Math.max(a.e, b.e), u: a.u || b.u });

const power = (v: number) => Number.isInteger(v)
  ? String(v).split('').map(x => '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'[Number(x)]).join('')
  : '^' + v;
const big = (c: Cost) => {
  if (c.u) return 'Unknown';
  if (c.e) return 'O(' + c.e + '\u207f)';
  const n = !c.p ? '' : c.p === 0.5 ? '\u221an' : c.p === 1 ? 'n' : 'n' + power(c.p);
  const log = !c.l ? '' : c.l === 1 ? 'log n' : 'log' + power(c.l) + ' n';
  return 'O(' + ([n, log].filter(Boolean).join(' ') || '1') + ')';
};
const UNKNOWN = { ...ONE, u: true };
export function growth(c: Complexity, n: number) {
  if (c.unknown || n < 1) return undefined;
  return c.exp ? c.exp ** n : n ** c.degree * Math.log2(n) ** c.log;
}

const vars = (e: Expr) => { const out: string[] = []; walkExpr(e, (x) => { if (x.k === 'var') out.push(x.n); }); return out; };
const has = (e: Expr, test: (x: Expr) => boolean) => { let hit = false; walkExpr(e, (x) => { if (test(x)) hit = true; }); return hit; };
/** The constant in `x * k`, `x / k` or `x + x`, if the expression scales a value. */
const factor = (e: Expr) => e.k === 'bin' && e.op === '/' && e.b.k === 'num' && e.b.v > 1 ? e.b.v : 0;
const fixedExpr = (e: Expr, fixed: Set<string>): boolean =>
  isConst(e) || (e.k === 'var' && fixed.has(e.n)) ||
  (e.k === 'bin' && fixedExpr(e.a, fixed) && fixedExpr(e.b, fixed));
function bound(e: Expr, fixed: Set<string>): Cost {
  if (fixedExpr(e, fixed)) return ONE;
  if (e.k === 'bin') {
    if (e.op === '*') return times(bound(e.a, fixed), bound(e.b, fixed));
    if (e.op === '+' || e.op === '-') return max(bound(e.a, fixed), bound(e.b, fixed));
    if (e.op === '/' && fixedExpr(e.b, fixed)) return bound(e.a, fixed);
  }
  return e.k === 'var' || e.k === 'len' ? N : UNKNOWN;
}

function whileCost(cond: Expr, body: Stmt[], fixed: Set<string>): Cost {
  if (body.some(s => s.kind === 'break' || s.kind === 'return') || (cond.k === 'num' && !cond.v)) return ONE;
  if (cond.k !== 'bin') return UNKNOWN;
  const watched = new Set(vars(cond));
  const closed = fixedExpr(cond, fixed);
  let result: Cost = UNKNOWN;
  const mids = new Set<string>();
  body.forEach(s => {
    if (s.kind !== 'set' && s.kind !== 'change') return;
    const e = s.value;
    if (factor(e) && vars(e).filter(x => watched.has(x)).length >= 2) mids.add(s.name);
    if (!watched.has(s.name)) return;
    const left = vars(cond.a).includes(s.name);
    const up = left ? ['<', '<='].includes(cond.op) : ['>', '>='].includes(cond.op);
    const down = left ? ['>', '>='].includes(cond.op) : ['<', '<='].includes(cond.op);
    if (vars(e).some(v => mids.has(v))) { result = LOG; return; }
    let delta = 0;
    if (s.kind === 'change' && e.k === 'num') delta = e.v;
    if (e.k === 'bin' && e.a.k === 'var' && e.a.n === s.name) {
      if (e.b.k === 'num') {
        if (s.kind === 'set' && (e.op === '+' || e.op === '-')) delta = e.b.v * (e.op === '+' ? 1 : -1);
        if ((up && e.op === '*' || down && e.op === '/') && e.b.v > 1) result = closed ? ONE : LOG;
      }
      if (up && e.op === '+' && e.b.k === 'var' && e.b.n === s.name) result = closed ? ONE : LOG;
    }
    if ((up && delta > 0) || (down && delta < 0)) {
      const square = has(cond, x => x.k === 'bin' && x.op === '*' && x.a.k === 'var' && x.b.k === 'var' && x.a.n === s.name && x.b.n === s.name);
      result = closed ? ONE : square ? { ...ONE, p: 0.5 } : N;
    }
  });
  return result;
}

export function analyzeComplexity(prog: Stmt[], varyingIndex?: number): Complexity {
  const fns = new Map<string, Extract<Stmt, { kind: 'function' }>>();
  walkStmts(prog, (s) => { if (s.kind === 'function') fns.set(s.name, s); });
  const memo = new Map<string, { time: Cost; space: Cost }>(); const active = new Set<string>();
  const loops: Complexity['loops'] = []; const seen = new Set<string>();
  const note = (id: string, text: string, grows: boolean) => { if (!seen.has(id)) { seen.add(id); loops.push({ id, text, grows }); } };

  const block = (ss: Stmt[], self: string, fixed: Set<string>): { time: Cost; space: Cost } => {
    let time = ONE; let space = ONE;
    const add = (r: { time: Cost; space: Cost }, k: Cost = ONE) => { time = max(time, times(k, r.time)); space = max(space, r.space); };

    fixed = new Set(fixed);
    for (const s of ss) {
      if (s.kind === 'set' || s.kind === 'change') {
        if ((varyingIndex === undefined || prog[varyingIndex] !== s) && fixedExpr(s.value, fixed) && (s.kind === 'set' || fixed.has(s.name))) fixed.add(s.name);
        else fixed.delete(s.name);
      }
      if (s.kind === 'custom') {
        if (s.block === 'r.right_assign' || s.block === 'typescript.typed') {
          if (s.inputs.value && fixedExpr(s.inputs.value, fixed)) fixed.add(s.fields.name);
          else fixed.delete(s.fields.name);
        } else if (s.block.endsWith('.arr_sort')) time = max(time, times(N, LOG));
        else if (/\.(arr_each|each|range_for|pairs|enumerate|keys|times)$/.test(s.block)) {
          for (const b of subBlocks(s)) add(block(b, self, fixed), N);
          note(s.id, 'Visit each item', true);
          continue;
        } else if (!s.block.endsWith('.use_lib') && !s.block.includes('.arr_')) add({ time: UNKNOWN, space: UNKNOWN });
      }
      if (s.kind === 'function') continue; // counted where it is called
      exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'call' && x.name !== self) add(call(x.name)); else if (x.k==='custom' && x.block.includes('.api_')) add({time:UNKNOWN,space:UNKNOWN}); }));
      if (s.kind === 'invoke' && s.name !== self) add(call(s.name));
      if (s.kind === 'repeat' || s.kind === 'for' || s.kind === 'while') {
        let k = ONE; let text = ''; let inner = fixed;
        if (s.kind === 'repeat') { k = bound(s.times, fixed); text = `repeat ${exprText(s.times)} times`; }
        else if (s.kind === 'for') {
          const window = s.to.k === 'bin' && s.to.op === '+' && s.to.a.k === 'var' && s.from.k === 'var' && s.to.a.n === s.from.n && isConst(s.to.b);
          if (!window) k = max(bound(s.from, fixed), bound(s.to, fixed));
          inner = new Set(fixed);
          if (k.p || k.u) inner.delete(s.name); else inner.add(s.name);
          text = `for ${s.name} from ${exprText(s.from)} to ${exprText(s.to)}`;
        } else { k = whileCost(s.cond, s.body, fixed); text = `while ${exprText(s.cond)}`; }
        note(s.id, text + ' / ' + big(k), !!(k.p || k.l || k.u));
        inner = new Set(inner);
        walkStmts(s.body, x => { if (x.kind === 'change' || x.kind === 'set') inner.delete(x.name); });
        const r = block(s.body, self, inner);
        time = max(time, times(k, r.time));
        let pushes = false; walkStmts(s.body, (x) => { if (x.kind === 'push') pushes = true; });
        space = max(space, pushes ? times(k, r.space.p || r.space.l ? r.space : ONE) : r.space);
      } else subBlocks(s).forEach((b) => add(block(b, self, fixed)));
      for (const nested of subBlocks(s)) walkStmts(nested, x => {
        if (x.kind === 'set' || x.kind === 'change') fixed.delete(x.name);
      });
      if (s.kind === 'return' || s.kind === 'break' || s.kind === 'continue') break;
    }
    return { time, space };
  };

  /** Most self-calls made on any one path, and whether one sits inside a loop. */
  const selfCalls = (ss: Stmt[], name: string): { k: number; looped: boolean; args: Expr[][] } => {
    let k = 0; let looped = false; const args: Expr[][] = [];
    for (let i = 0; i < ss.length; i++) {
      const s = ss[i];
      if (s.kind === 'invoke' && s.name === name) { k++; args.push(s.args); }
      exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'call' && x.name === name) { k++; args.push(x.args); } }));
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
    if (!fn && /^(?:(?:Math|math|std)\.)?(?:sqrt|abs|floor|ceil|ceiling|min|max|pow|sin|cos|exp|log)$/.test(name)) return { time: ONE, space: ONE };
    if (!fn || active.size >= 160) return { time: UNKNOWN, space: UNKNOWN };
    if (active.has(name)) return { time: UNKNOWN, space: UNKNOWN }; // functions calling each other
    active.add(name);
    const body = block(fn.body, name, new Set());
    const { k, looped, args } = selfCalls(fn.body, name);
    let out = body;
    if (k) {
      // Every recursive path must shrink the same parameter in the same way.
      let b = 0;
      let guarded = false;
      for (const [i, param] of fn.params.entries()) {
        if (!fn.body.some(s => s.kind === 'if' && vars(s.cond).includes(param))) continue;
        const changes = args.map(values => values[i]).map(a => {
          if (a?.k !== 'bin' || a.a.k !== 'var' || a.a.n !== param || a.b.k !== 'num') return 0;
          return a.op === '-' && a.b.v > 0 ? -1 : factor(a);
        });
        if (changes[0] && changes.every(v => v === changes[0])) {
          guarded = true;
          b = changes[0] === -1 ? 0 : changes[0];
          break;
        }
      }
      let time: Cost; let depth: Cost;
      if (looped || !guarded) { time = UNKNOWN; depth = UNKNOWN; }
      else if (!b) { depth = N; time = k === 1 ? times(N, body.time) : { ...ONE, e: k }; }
      else {
        depth = LOG; const crit = Math.round((Math.log(k) / Math.log(b)) * 100) / 100; const d = body.time.p;
        time = d > crit ? body.time : d === crit ? times(body.time, LOG) : { ...ONE, p: crit };
      }
      out = { time: body.time.u ? UNKNOWN : time, space: max(body.space, depth) };
      note(fn.id, `${name}() calls itself${k > 1 ? ` ${k} times` : ''}`, true);
    }
    active.delete(name); memo.set(name, out);
    return out;
  }

  const { time, space } = block(prog, '', new Set());
  return { degree: time.p, log: time.l, exp: time.e, unknown: !!time.u, time: big(time), space: big(space), loops };
}
