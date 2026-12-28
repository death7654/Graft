import type { Expr, ExecutionStep, HeapObject, MemorySnapshot, Stmt, VariableEntry } from '../types';
type Scalar = number | string;
type Val = Scalar | { ref: string };
const truthy = (v: Scalar) => (typeof v === 'string' ? v.length > 0 : v !== 0);
const num = (v: Scalar) => (typeof v === 'number' ? v : Number(v) || 0);
class Signal { constructor(readonly kind: 'break' | 'continue') {} }
class StepLimit extends Error {}
class ReturnSignal { constructor(readonly value: Scalar) {} }

/** What a pack's custom blocks mean to the simulator. Packs only describe their blocks, so these are looked up by the block's key. */
export interface CustomSim { nativeOnly?: boolean; label: string; sim?: 'none' | 'assign' | 'print' | 'input' | 'list_new' | 'list_set' | 'list_pop' | 'list_sort' | 'list_each'; defines?: { arg: string; type: 'int' | 'float' | 'str' | 'list' }[]; valueType?: 'int' | 'float' | 'str' | 'list'; printArg?: string }
export type CustomLookup = (block: string) => CustomSim | undefined;

/** Deterministic interpreter: records one ExecutionStep (with a memory snapshot) per executed block. */
export function runProgram(prog: Stmt[], limit = 400, custom: CustomLookup = () => undefined, inputs: string[] = [], external: Set<string> | boolean = false): ExecutionStep[] {
  let nextInput = 0;
  let concatenated=0;
  const add=(a:Scalar,b:Scalar):Scalar=>{
    if(typeof a==='number'&&typeof b==='number')return a+b;
    const size=String(a).length+String(b).length;
    concatenated+=size;
    if(size>262144||concatenated>4194304)throw Error('Simulator text limit reached. Check for repeated string growth.');
    return String(a)+String(b);
  };
  const locals = new Map<Stmt,Set<string>>();
  const vars = new Map<string, Val>(); const functions = new Map<string, Extract<Stmt, { kind: 'function' }>>(); const heap = new Map<string, Scalar[]>();
  const out: string[] = []; const steps: ExecutionStep[] = []; const stack = ['main()']; const scopes = ['global']; let addr = 0x1000;
  const list = (e: Expr) => { if (e.k !== 'var') return null; const v = vars.get(e.n); return typeof v === 'object' ? heap.get(v.ref) ?? null : null; };
  const math = new Map<string, (...args: number[]) => number>([
    ['sqrt', Math.sqrt], ['abs', Math.abs], ['floor', Math.floor], ['ceil', Math.ceil],
    ['ceiling', Math.ceil], ['min', Math.min], ['max', Math.max], ['pow', Math.pow],
    ['sin', Math.sin], ['cos', Math.cos], ['exp', Math.exp], ['log', Math.log],
  ]);
  const ev = (e: Expr): Scalar => {
    switch (e.k) {
      case 'num': case 'str': return e.v;
      case 'var': { const v = vars.get(e.n); return v === undefined ? 0 : typeof v === 'object' ? heap.get(v.ref)!.length : v; }
      case 'not': return +!truthy(ev(e.a));
      case 'len': { const l = list(e.a); if (l) return l.length; const v = ev(e.a); return typeof v === 'string' ? v.length : 0; }
      case 'idx': { const i = Math.trunc(num(ev(e.b))); const l = list(e.a); if (l) return l[i] ?? 0; const v = ev(e.a); return typeof v === 'string' ? v[i] ?? '' : 0; }
      case 'custom': {
        if (custom(e.block)?.nativeOnly) throw Error('Use Native Run for '+e.block+'. Its result is unavailable in the simulator.');
        const args = Object.values(e.inputs).map(ev);
        if (e.block === 'python.py_input_text') return inputs[nextInput++] ?? '';
        if (e.block === 'python.py_int') return Math.trunc(num(args[0]));
        const op = math.get(e.block.split('_').pop()!);
        if (op) return op(...args.map(num));
        return custom(e.block)?.valueType === 'str' ? '' : 0;
      }
      case 'call': { const fn = functions.get(e.name); if (!fn) {
          const op = math.get(e.name.replace(/^(math|Math|std)\./, ''));
          if (op) return op(...e.args.map(a => num(ev(a))));
          if (external || e.name.includes('.')) throw new Error('Use Native Run for external call ' + e.name);
        }
        if (scopes.length >= 128) throw new Error('Simulator recursion limit reached. Check the base case.');
         if (!fn) throw new Error(`Unknown function '${e.name}'`); const args = e.args.map(ev); if (args.length !== fn.params.length) throw new Error(`${e.name}() expects ${fn.params.length} argument(s), got ${args.length}`); const before = new Map(vars); fn.params.forEach((p, i) => vars.set(p, args[i])); stack.push(`${e.name}()`); scopes.push(e.name); try { exec(fn.body); return 0; } catch (err) { if (err instanceof ReturnSignal) return err.value; throw err; } finally { scopes.pop(); stack.pop(); let own = locals.get(fn);
          if (!own) { own = new Set(fn.params);
          const scan = (ss: Stmt[]) => ss.forEach((s) => { if (s.kind === 'set' || s.kind === 'for') own!.add(s.name); Object.values(s).forEach((v) => { if (Array.isArray(v) && v[0]?.kind) scan(v as Stmt[]); }); });
          scan(fn.body); locals.set(fn,own); } vars.forEach((v, k) => { if (before.has(k) && !own!.has(k)) before.set(k, v); }); vars.clear(); before.forEach((v, k) => vars.set(k, v)); } }
      case 'bin': {
        const a = ev(e.a);
        if (e.op === 'and' && !truthy(a)) return 0;
        if (e.op === 'or' && truthy(a)) return 1;
        const b = ev(e.b);
        switch (e.op) {
          case '+': return add(a,b);
          case '-': return num(a) - num(b); case '*': return num(a) * num(b);
          case '/': return !num(b) ? 0 : Number.isInteger(a) && Number.isInteger(b) ? Math.trunc(num(a) / num(b)) : num(a) / num(b); case '%': return num(b) ? num(a) % num(b) : 0;
          case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b);
          case '!=': return +(a !== b); case 'and': return +(truthy(a) && truthy(b)); case 'or': return +(truthy(a) || truthy(b));
          default: return +(a === b);
        }
      }
    }
  };
  const show = (v: Scalar) => (typeof v === 'string' ? `"${v}"` : String(v));
  const snap = (changed: string[]): MemorySnapshot => {
    const variables: VariableEntry[] = [...vars].map(([name, v]) => ({ name, scope: scopes[scopes.length - 1], changed: changed.includes(name),
      type: typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'float') : typeof v === 'string' ? 'str' : 'list', value: typeof v === 'object' ? `→ ${v.ref}` : show(v), ref: typeof v === 'object' ? v.ref : undefined }));
    const h: HeapObject[] = [...heap].map(([id, items]) => ({ id, kind: 'array', items: [...items] }));
    return { variables, heap: h, slotsUsed: variables.length + h.reduce((n, o) => n + o.items.length, 0) };
  };
  let lastOutput: string[] = [];
  const emit = (s: Stmt, label: string, changed: string[] = []) => {
    if (steps.length >= limit) throw new StepLimit('step limit');
    // Output is append-only. Share unchanged prefixes between adjacent steps.
    if (out.length !== lastOutput.length) lastOutput = [...out];
    steps.push({ index: steps.length, blockId: s.id, label, stack: [...stack], memory: snap(changed), output: lastOutput });
  };
  /** Runs a loop body; `break` leaves the loop, `continue` skips to the next round. Returns true when the loop should stop. */
  const body = (ss: Stmt[], frame: string): boolean => {
    stack.push(frame);
    try { exec(ss); return false; }
    catch (e) { if (e instanceof Signal) return e.kind === 'break'; throw e; }
    finally { stack.pop(); }
  };
  // A loop can run without emitting a step (e.g. nested empty repeats).
  let budget = Math.max(10000, limit * 100);
  const exec = (ss: Stmt[]) => {
    if (--budget < 0) throw Error('Simulator operation budget exceeded. Reduce the input size.');
    for (const s of ss) {
      switch (s.kind) {
        case 'function': emit(s, `def ${s.name}(${s.params.join(', ')})`); break;
        case 'invoke': { ev({ k: 'call', name: s.name, args: s.args }); emit(s, `${s.name}()`); break; }
        case 'return': { const v = s.value ? ev(s.value) : 0; emit(s, `return ${show(v)}`); throw new ReturnSignal(v); }
        case 'set': { const v = ev(s.value); vars.set(s.name, v); emit(s, `${s.name} = ${show(v)}`, [s.name]); break; }
        case 'change': {
          const cur = vars.get(s.name); const base: Scalar = cur === undefined || typeof cur === 'object' ? 0 : cur; const d = ev(s.value);
          const v = add(base,d); vars.set(s.name, v); emit(s, `${s.name} += ${show(d)}  →  ${show(v)}`, [s.name]); break;
        }
        case 'print': { const v = ev(s.value); out.push(String(v)); emit(s, `print ${show(v)}`); break; }
        case 'push': {
          let v = vars.get(s.name);
          if (typeof v !== 'object') { v = { ref: `0x${(addr += 16).toString(16)}` }; heap.set(v.ref, []); vars.set(s.name, v); }
          const x = ev(s.value); heap.get(v.ref)!.push(x); emit(s, `${s.name}.push(${show(x)})`, [s.name]); break;
        }
        case 'break': emit(s, 'break'); throw new Signal('break');
        case 'continue': emit(s, 'continue'); throw new Signal('continue');
        case 'repeat': {
          const n = Math.trunc(num(ev(s.times))); emit(s, `repeat ×${n}`);
          if (!s.body.length) break;
          for (let i = 1; i <= n; i++) if (body(s.body, `repeat ${i}/${n}`)) break;
          break;
        }
        case 'for': {
          const a = Math.trunc(num(ev(s.from))), b = Math.trunc(num(ev(s.to))); let ran = false;
          for (let i = a; i < b; i++) { ran = true; vars.set(s.name, i); emit(s, `for ${s.name} = ${i}  (${a} to ${b - 1})`, [s.name]); if (body(s.body, `for ${s.name}=${i}`)) break; }
          if (!ran) emit(s, `for ${s.name}: nothing to loop over`);
          break;
        }
        case 'while': {
          let n = 0;
          for (;;) {
            const c = truthy(ev(s.cond)); emit(s, `while → ${c}`); if (!c) break; // every check is a step, so runaway loops hit the step limit
            if (body(s.body, `while #${++n}`)) break;
          }
          break;
        }
        case 'if': {
          const c = truthy(ev(s.cond)); emit(s, `if → ${c}`);
          if (c) { stack.push('if'); try { exec(s.body); } finally { stack.pop(); } }
          else if (s.orelse?.length) { stack.push('else'); try { exec(s.orelse); } finally { stack.pop(); } }
          break;
        }
        case 'custom': {
          if (custom(s.block)?.nativeOnly) { emit(s, 'Skipped ' + s.block + '. Use Native Run to execute it.'); break; }
          if (s.block === 'cpp.class_def' || s.block === 'cpp.method') {
            emit(s, 'Definition only. Use Native Run for C++ objects.');
            break;
          }
          const m = custom(s.block); const label = m?.label ?? s.block; const vals = m?.sim?.startsWith('list_') ? [] : Object.values(s.inputs).map(ev); const changed: string[] = [];
          if (m?.sim === 'assign' || s.block === 'r.right_assign' || s.block === 'typescript.typed') {
            const value = vals[0] ?? 0;
            vars.set(s.fields.name, value);
            emit(s, s.fields.name + ' = ' + show(value), [s.fields.name]);
            break;
          }
          if (m?.sim?.startsWith('list_')) {
            const name = s.fields.name;
            if (m.sim === 'list_new') { const ref = `0x${(addr += 16).toString(16)}`; heap.set(ref, (s.fields.items ?? '').split(',').filter((x) => x.trim()).map(Number)); vars.set(name, { ref }); emit(s, `new array ${name}`, [name]); break; }
            const items = list({ k: 'var', n: name }); if (!items) throw new Error(`'${name}' is not an array`);
            if (m.sim === 'list_each') { emit(s, `for each in ${name}`); for (const x of [...items]) { vars.set(s.fields.item, x); emit(s, `${s.fields.item} = ${show(x)}`, [s.fields.item]); if (body(Object.values(s.bodies)[0] ?? [], `each ${name}`)) break; } break; }
            if (m.sim === 'list_set') { const i = Math.trunc(num(ev(s.inputs.index))); if (i < 0 || i >= items.length) throw new Error(`Index ${i} is outside '${name}'`); items[i] = ev(s.inputs.value); }
            else if (m.sim === 'list_pop') items.pop();
            else items.sort((a, b) => num(a) - num(b));
            emit(s, `${label} ${name}`, [name]); break;
          }
          for (const d of m?.defines ?? []) { const n = s.fields[d.arg]; if (n) { const given = m?.sim === 'input' ? inputs[nextInput++] ?? '' : ''; vars.set(n, d.type === 'str' ? given : Number(given) || 0); changed.push(n); } }
          if (m?.sim === 'print') { const text = m.printArg && m.printArg in s.fields ? s.fields[m.printArg] : String(vals[0] ?? ''); out.push(text); emit(s, `${label}: print "${text}"`); }
          else if (m?.sim === 'input') emit(s, `${label}: read input`, changed);
          else emit(s, `${label} (not simulated${changed.length ? `; ${changed.join(', ')} assumed 0` : ''})`, changed);
          for (const b of Object.values(s.bodies)) { stack.push(label); try { exec(b); } finally { stack.pop(); } }
          break;
        }
      }
    }
  };
  for (const s of prog) if (s.kind === 'function') functions.set(s.name, s);
  try { exec(prog); } catch (e) { if (!(e instanceof StepLimit) && !(e instanceof Signal)) throw e; /* step limit reached: keep the trace so far */ }
  return steps;
}
