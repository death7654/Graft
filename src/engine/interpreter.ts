import type { Expr, ExecutionStep, HeapObject, MemorySnapshot, Stmt, VariableEntry } from '../types';
type Scalar = number | string;
type Val = Scalar | { ref: string };
const truthy = (v: Scalar) => (typeof v === 'string' ? v.length > 0 : v !== 0);
const num = (v: Scalar) => (typeof v === 'number' ? v : Number(v) || 0);

/** Deterministic interpreter: records one ExecutionStep (with a memory snapshot) per executed block. */
export function runProgram(prog: Stmt[], limit = 400): ExecutionStep[] {
  const vars = new Map<string, Val>(); const heap = new Map<string, Scalar[]>();
  const out: string[] = []; const steps: ExecutionStep[] = []; const stack = ['main()']; let addr = 0x1000;
  const list = (e: Expr) => { if (e.k !== 'var') return null; const v = vars.get(e.n); return typeof v === 'object' ? heap.get(v.ref) ?? null : null; };
  const ev = (e: Expr): Scalar => {
    switch (e.k) {
      case 'num': case 'str': return e.v;
      case 'var': { const v = vars.get(e.n); return v === undefined ? 0 : typeof v === 'object' ? heap.get(v.ref)!.length : v; }
      case 'not': return +!truthy(ev(e.a));
      case 'len': { const l = list(e.a); if (l) return l.length; const v = ev(e.a); return typeof v === 'string' ? v.length : 0; }
      case 'idx': { const i = Math.trunc(num(ev(e.b))); const l = list(e.a); if (l) return l[i] ?? 0; const v = ev(e.a); return typeof v === 'string' ? v[i] ?? '' : 0; }
      case 'bin': {
        const a = ev(e.a), b = ev(e.b);
        switch (e.op) {
          case '+': return typeof a === 'string' || typeof b === 'string' ? `${a}${b}` : a + b;
          case '-': return num(a) - num(b); case '*': return num(a) * num(b);
          case '/': return num(b) ? Math.trunc(num(a) / num(b)) : 0; case '%': return num(b) ? num(a) % num(b) : 0;
          case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b);
          case '!=': return +(a !== b); case 'and': return +(truthy(a) && truthy(b)); case 'or': return +(truthy(a) || truthy(b));
          default: return +(a === b);
        }
      }
    }
  };
  const show = (v: Scalar) => (typeof v === 'string' ? `"${v}"` : String(v));
  const snap = (changed: string[]): MemorySnapshot => {
    const variables: VariableEntry[] = [...vars].map(([name, v]) => ({ name, scope: 'global', changed: changed.includes(name),
      type: typeof v === 'number' ? 'int' : typeof v === 'string' ? 'str' : 'list', value: typeof v === 'object' ? `→ ${v.ref}` : show(v), ref: typeof v === 'object' ? v.ref : undefined }));
    const h: HeapObject[] = [...heap].map(([id, items]) => ({ id, kind: 'array', items: [...items] }));
    return { variables, heap: h, slotsUsed: variables.length + h.reduce((n, o) => n + o.items.length, 0) };
  };
  const emit = (s: Stmt, label: string, changed: string[] = []) => {
    if (steps.length >= limit) throw new Error('step limit');
    steps.push({ index: steps.length, blockId: s.id, label, stack: [...stack], memory: snap(changed), output: [...out] });
  };
  const exec = (ss: Stmt[]) => {
    for (const s of ss) {
      switch (s.kind) {
        case 'set': { const v = ev(s.value); vars.set(s.name, v); emit(s, `${s.name} = ${show(v)}`, [s.name]); break; }
        case 'change': {
          const cur = vars.get(s.name); const base: Scalar = cur === undefined || typeof cur === 'object' ? 0 : cur; const d = ev(s.value);
          const v = typeof base === 'string' || typeof d === 'string' ? `${base}${d}` : base + d; vars.set(s.name, v); emit(s, `${s.name} += ${show(d)}  →  ${show(v)}`, [s.name]); break;
        }
        case 'print': { const v = ev(s.value); out.push(String(v)); emit(s, `print ${show(v)}`); break; }
        case 'push': {
          let v = vars.get(s.name);
          if (typeof v !== 'object') { v = { ref: `0x${(addr += 16).toString(16)}` }; heap.set(v.ref, []); vars.set(s.name, v); }
          const x = ev(s.value); heap.get(v.ref)!.push(x); emit(s, `${s.name}.push(${show(x)})`, [s.name]); break;
        }
        case 'repeat': {
          const n = Math.trunc(num(ev(s.times))); emit(s, `repeat ×${n}`);
          for (let i = 1; i <= n; i++) { stack.push(`repeat ${i}/${n}`); exec(s.body); stack.pop(); }
          break;
        }
        case 'for': {
          const a = Math.trunc(num(ev(s.from))), b = Math.trunc(num(ev(s.to)));
          for (let i = a; i < b; i++) { vars.set(s.name, i); emit(s, `for ${s.name} = ${i}  (${a} to ${b - 1})`, [s.name]); stack.push(`for ${s.name}=${i}`); exec(s.body); stack.pop(); }
          if (a >= b) emit(s, `for ${s.name}: nothing to loop over`);
          break;
        }
        case 'while': {
          let n = 0;
          for (;;) {
            const c = truthy(ev(s.cond)); emit(s, `while → ${c}`); if (!c) break; // every check is a step, so runaway loops hit the step limit
            stack.push(`while #${++n}`); exec(s.body); stack.pop();
          }
          break;
        }
        case 'if': {
          const c = truthy(ev(s.cond)); emit(s, `if → ${c}`);
          if (c) { stack.push('if'); exec(s.body); stack.pop(); } else if (s.orelse?.length) { stack.push('else'); exec(s.orelse); stack.pop(); }
          break;
        }
      }
    }
  };
  try { exec(prog); } catch { /* step limit reached: keep the trace so far */ }
  return steps;
}
