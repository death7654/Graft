import type { Expr, ExecutionStep, HeapObject, MemorySnapshot, Stmt, VariableEntry } from '../types';
type Val = number | { ref: string };

/** Deterministic interpreter: records one ExecutionStep (with a memory snapshot) per executed block. */
export function runProgram(prog: Stmt[], limit = 400): ExecutionStep[] {
  const vars = new Map<string, Val>(); const heap = new Map<string, number[]>();
  const out: string[] = []; const steps: ExecutionStep[] = []; const stack = ['main()']; let addr = 0x1000;
  const ev = (e: Expr): number => {
    if (e.k === 'num') return e.v;
    if (e.k === 'var') { const v = vars.get(e.n); return v === undefined ? 0 : typeof v === 'number' ? v : heap.get(v.ref)!.length; }
    const a = ev(e.a), b = ev(e.b);
    switch (e.op) { case '+': return a + b; case '-': return a - b; case '*': return a * b;
      case '/': return b ? Math.trunc(a / b) : 0; case '%': return b ? a % b : 0;
      case '<': return +(a < b); case '>': return +(a > b); default: return +(a === b); }
  };
  const snap = (changed: string[]): MemorySnapshot => {
    const variables: VariableEntry[] = [...vars].map(([name, v]) => ({ name, scope: 'global', changed: changed.includes(name),
      type: typeof v === 'number' ? 'int' : 'int[]', value: typeof v === 'number' ? String(v) : `→ ${v.ref}`, ref: typeof v === 'number' ? undefined : v.ref }));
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
        case 'set': { const v = ev(s.value); vars.set(s.name, v); emit(s, `${s.name} = ${v}`, [s.name]); break; }
        case 'print': { const v = ev(s.value); out.push(String(v)); emit(s, `print ${v}`); break; }
        case 'push': {
          let v = vars.get(s.name);
          if (typeof v !== 'object') { v = { ref: `0x${(addr += 16).toString(16)}` }; heap.set(v.ref, []); vars.set(s.name, v); }
          const x = ev(s.value); heap.get(v.ref)!.push(x); emit(s, `${s.name}.push(${x})`, [s.name]); break;
        }
        case 'repeat': {
          const n = ev(s.times); emit(s, `repeat ×${n}`);
          for (let i = 1; i <= n; i++) { stack.push(`repeat ${i}/${n}`); exec(s.body); stack.pop(); }
          break;
        }
        case 'if': { const c = ev(s.cond) !== 0; emit(s, `if → ${c}`); if (c) { stack.push('if'); exec(s.body); stack.pop(); } break; }
      }
    }
  };
  try { exec(prog); } catch { /* step limit reached: keep the trace so far */ }
  return steps;
}
