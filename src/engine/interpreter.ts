import {objectLayout,type Instance,type Block,type Method} from './objects';
import {parseFieldArgs} from '../languages/arguments';
import type { CustomBlockDef, Expr, ExecutionStep, HeapObject, MemorySnapshot, Stmt, VariableEntry } from '../types';
type Scalar = number | string;
type Val = Scalar | { ref: string };
const truthy = (v: Scalar) => (typeof v === 'string' ? v.length > 0 : v !== 0);
const num = (v: Scalar) => (typeof v === 'number' ? v : Number(v) || 0);
class Signal { constructor(readonly kind: 'break' | 'continue') {} }
class StepLimit extends Error {}
class ReturnSignal { constructor(readonly value: Scalar) {} }

/** What a pack's custom blocks mean to the simulator. Packs only describe their blocks, so these are looked up by the block's key. */
export interface CustomSim { nativeOnly?: boolean; label: string; sim?: CustomBlockDef['sim']; defines?: { arg: string; type: 'int' | 'float' | 'str' | 'list' }[]; valueType?: 'int' | 'float' | 'str' | 'list'; printArg?: string }
export type CustomLookup = (block: string) => CustomSim | undefined;

/** Deterministic interpreter: records one ExecutionStep (with a memory snapshot) per executed block. */
export function runProgram(prog: Stmt[], limit = 400, custom: CustomLookup = () => undefined, inputs: string[] = [], external: Set<string> | boolean = false, files:ReadonlyMap<string,string>=new Map(),rootLabel="main()"): ExecutionStep[] {
  let nextInput = 0,randomState=1;
  let concatenated=0;
  const add=(a:Scalar,b:Scalar):Scalar=>{
    if(typeof a==='number'&&typeof b==='number')return a+b;
    const size=String(a).length+String(b).length;
    concatenated+=size;
    if(size>262144||concatenated>4194304)throw Error('Simulator text limit reached. Check for repeated string growth.');
    return String(a)+String(b);
  };
  const frames:{locals:Set<string>;outer:Map<string,Scalar>}[]=[];
  const classes=new Map<string,Block>(),objects=new Map<string,Instance>();
  const aliases=new Map<string,string>();
  const factors=new Map<string,Scalar[]>();
  let plot:readonly number[]|undefined;
  const pointers=new Map<string,string>();
  const readers=new Map<string,{text:string;at:number}>();
  const sets=new Map<string,Set<Scalar>>();
  const locals = new Map<Stmt,Set<string>>();
  const vars = new Map<string, Val>(); const functions = new Map<string, Extract<Stmt, { kind: 'function' }>>(); const heap = new Map<string, Scalar[]>();
  const out: string[] = []; const steps: ExecutionStep[] = []; const stack = [rootLabel]; const scopes = ['global']; let addr = 0x1000; let repeatedSlots=0;
  const list = (e: Expr) => { if (e.k !== 'var') return null; const v = vars.get(e.n); return typeof v === 'object' ? heap.get(v.ref) ?? null : null; };
  const math = new Map<string, (...args: number[]) => number>([
    ['sqrt', Math.sqrt], ['abs', Math.abs], ['floor', Math.floor], ['ceil', Math.ceil],
    ['ceiling', Math.ceil], ['min', Math.min], ['max', Math.max], ['pow', Math.pow],
    ['sin', Math.sin], ['cos', Math.cos], ['exp', Math.exp], ['log', Math.log],
  ]);
  const aggregate=(op:string,items:Scalar[])=>{
    if(items.some(x=>typeof x!=='number'))throw Error(op+' needs a numeric vector');
    const values=items as number[];
    switch(op){
      case 'length':return values.length;
      case 'sum':return values.reduce((a,b)=>a+b,0);
      case 'mean':return values.reduce((a,b)=>a+b,0)/values.length;
      case 'prod':return values.reduce((a,b)=>a*b,1);
      case 'min':return values.reduce((a,b)=>Math.min(a,b),Infinity);
      case 'max':return values.reduce((a,b)=>Math.max(a,b),-Infinity);
      default:throw Error('Use Native Run for '+op);
    }
  };
  const ev = (e: Expr): Scalar => {
    switch (e.k) {
      case 'num': case 'str': return e.v;
      case 'var': { const v = vars.get(e.n); return v === undefined ? 0 : typeof v === 'object' ? heap.get(v.ref)!.length : v; }
      case 'not': return +!truthy(ev(e.a));
      case 'len': { const l = list(e.a); if (l) return l.length; const v = ev(e.a); return typeof v === 'string' ? v.length : 0; }
      case 'idx': { const i = Math.trunc(num(ev(e.b))); const l = list(e.a); if (l) return l[i] ?? 0; const v = ev(e.a); return typeof v === 'string' ? v[i] ?? '' : 0; }
      case 'custom': {
        if (custom(e.block)?.nativeOnly) throw Error('Use Native Run for '+e.block+'. Its result is unavailable in the simulator.');
        if(custom(e.block)?.sim==='random_int'){
          // Repeatable teaching sequence. Native rand implementations vary.
          randomState=(Math.imul(randomState,1103515245)+12345)>>>0;
          return (randomState>>>16)&32767;
        }
        if(custom(e.block)?.sim==='falsey')return 0;
        if(custom(e.block)?.sim==='deref'){
          const target=pointers.get(e.fields.pointer);
          if(!target||!vars.has(target))throw Error('Invalid pointer '+e.fields.pointer);
          return ev({k:'var',n:target});
        }
        if(custom(e.block)?.sim==='member_read'){
          const key=e.fields.space?e.fields.space+'::'+e.fields.field:e.fields.object+'.'+e.fields.field;
          if(!vars.has(key))throw Error('Unknown member '+key);
          return ev({k:'var',n:key});
        }
        if(custom(e.block)?.sim==='aggregate'){
          const a=e.inputs.items;
          const key=a.k==='custom'&&custom(a.block)?.sim==='member_read'?a.fields.object+'.'+a.fields.field:undefined;
          return aggregate(e.block.split('_').pop()!,list(key?{k:'var',n:key}:a)??[ev(a)]);
        }
        const args = Object.values(e.inputs).map(ev);
        if (e.block === 'python.py_input_text') return inputs[nextInput++] ?? '';
        if (e.block === 'python.py_int') return Math.trunc(num(args[0]));
        const op = math.get(e.block.split('_').pop()!);
        if (op) return op(...args.map(num));
        return custom(e.block)?.valueType === 'str' ? '' : 0;
      }
      case 'call': {
        const [receiver,method]=e.name.split('.');
        const reader=readers.get(receiver);
        if(reader&&(method==='read'||method==='readline')&&!e.args.length){
          const end=method==='readline'?reader.text.indexOf('\n',reader.at):-1;
          const value=reader.text.slice(reader.at,end<0?undefined:end+1);
          reader.at+=value.length;return value;
        }
        if(method&&objects.has(receiver))return callMethod(receiver,method,e.args.map(ev));
        const fn = functions.get(e.name); if (!fn) {
          const op = math.get(e.name.replace(/^(math|Math|std)\./, ''));
          if (op) return op(...e.args.map(a => num(ev(a))));
          if (external || e.name.includes('.')) throw new Error('Use Native Run for external call ' + e.name);
        }
        if (scopes.length >= 128) throw new Error('Simulator recursion limit reached. Check the base case.');
         if (!fn) throw new Error(`Unknown function '${e.name}'`); const args = e.args.map(ev); if (args.length !== fn.params.length) throw new Error(`${e.name}() expects ${fn.params.length} argument(s), got ${args.length}`); const before = new Map(vars); frames.push({locals:new Set(fn.params),outer:new Map()}); fn.params.forEach((p, i) => vars.set(p, args[i])); stack.push(`${e.name}()`); scopes.push(e.name); try { exec(fn.body); return 0; } catch (err) { if (err instanceof ReturnSignal) return err.value; throw err; } finally { scopes.pop(); stack.pop(); let own = locals.get(fn);
          if (!own) { own = new Set(fn.params);
          const scan = (ss: Stmt[]) => ss.forEach((s) => { if (s.kind === 'set' || s.kind === 'for') own!.add(s.name); Object.values(s).forEach((v) => { if (Array.isArray(v) && v[0]?.kind) scan(v as Stmt[]); }); });
          scan(fn.body); locals.set(fn,own); } vars.forEach((v, k) => { if (before.has(k) && !own!.has(k)) before.set(k, v); }); frames.pop()!.outer.forEach((v,k)=>before.set(k,v)); vars.clear(); before.forEach((v, k) => vars.set(k, v)); } }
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
    steps.push({ plot,index: steps.length, blockId: s.id, label, stack: [...stack], memory: snap(changed), output: lastOutput });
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
  function invokeMember(name:string,instance:Instance,method:Method,args:Scalar[]):Scalar{
    if(method.params.length!==args.length)throw Error('Wrong number of method arguments');
    if(scopes.length>=128)throw Error('Simulator recursion limit reached');
    const before=new Map(vars);
    const label=name+'.'+(method.block.fields.signature??method.block.block);
    stack.push(label);scopes.push(label);
    try{
      for(const field of instance.fields)vars.set(field,vars.get(name+'.'+field)!);
      method.params.forEach((p,i)=>vars.set(p,args[i]));
      emit(method.block,label);
      exec(method.block.bodies.body??[]);
      return 0;
    }catch(error){
      if(error instanceof ReturnSignal)return error.value;
      throw error;
    }finally{
      for(const field of instance.fields)if(!method.params.includes(field))before.set(name+'.'+field,vars.get(field)!);
      vars.clear();before.forEach((v,k)=>vars.set(k,v));
      stack.pop();scopes.pop();
    }
  }
  function callMethod(name:string,key:string,args:Scalar[]){
    const instance=objects.get(name);
    const method=instance?.methods.get(key);
    if(!instance||!method)throw Error('Use Native Run for '+name+'.'+key);
    return invokeMember(name,instance,method,args);
  }
  const exec = (ss: Stmt[]) => {
    if (--budget < 0) throw Error('Simulator operation budget exceeded. Reduce the input size.');
    for (const s of ss) {
      if(s.sourceScope==='definition')continue;
      switch (s.kind) {
        case 'function': emit(s, `def ${s.name}(${s.params.join(', ')})`); break;
        case 'invoke': { ev({ k: 'call', name: s.name, args: s.args }); emit(s, `${s.name}()`); break; }
        case 'return': { const v = s.value ? ev(s.value) : 0; emit(s, `return ${show(v)}`); throw new ReturnSignal(v); }
        case 'set': { const v = ev(s.value); frames[frames.length-1]?.locals.add(s.name);vars.set(s.name, v); emit(s, `${s.name} = ${show(v)}`, [s.name]); break; }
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
          if(s.iterable){
            const call=s.to.k==='call'&&s.to.name==='enumerate'?s.to:undefined;
            const values=list(call?call.args[0]??{k:'num',v:0}:s.to);
            const [first,second]=s.name.split(/\s*,\s*/);
            if(!values||(!call&&second)||(call&&call.args.length>2))throw Error('Use Native Run for this iterable');
            const offset=call?.args[1]?num(ev(call.args[1])):0;
            if(!Number.isSafeInteger(offset))throw Error('Expected an integer start');
            emit(s,'Iterate '+s.name);
            for(let i=0;i<values.length;i++){
              if(!call)vars.set(first,values[i]);
              else if(second){vars.set(first,i+offset);vars.set(second,values[i]);}
              else {
                const ref='0x'+(addr+=16).toString(16);
                heap.set(ref,[i+offset,values[i]]);vars.set(first,{ref});
              }
              emit(s,'for '+s.name+' #'+i,[first,...second?[second]:[]]);
              if(body(s.body,'for '+s.name))break;
            }
            break;
          }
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
          const m=custom(s.block),label=m?.label??s.block;
          const f=s.fields,children=s.bodies.body??[];
          if(m?.sim==='declaration'||s.block==='cpp.access'||s.block==='cpp.member'||m?.sim==='enum_member'){
            emit(s,'Declaration: '+label);break;
          }
          if(m?.sim==='alias'){
            aliases.set(f.alias,aliases.get(f.type)??f.type);
            emit(s,'Alias '+f.alias+' for '+f.type);break;
          }
          if(m?.sim==='namespace'){
            const saved=new Map(vars);
            for(const c of children){
              if(c.kind==='function')functions.set(f.space+'::'+c.name,c);
              else if(c.kind==='custom'&&c.block==='cpp.class_def')classes.set(f.space+'::'+c.fields.name,c);
              else exec([c]);
            }
            const members=[...vars].filter(([name,value])=>!saved.has(name)||saved.get(name)!==value);
            vars.clear();saved.forEach((v,k)=>vars.set(k,v));
            members.forEach(([name,value])=>vars.set(f.space+'::'+name,value));
            emit(s,'Namespace '+f.space);break;
          }
          if(m?.sim==='summary'||m?.sim==='factor'||m?.sim==='plot'){
            const a=s.inputs.value;
            const target=a.k==='custom'&&custom(a.block)?.sim==='member_read'?{k:'var' as const,n:a.fields.object+'.'+a.fields.field}:a;
            const values=list(target)??[ev(a)];
            const binding=target.k==='var'?vars.get(target.n):undefined;
            const levels=typeof binding==='object'?factors.get(binding.ref):undefined;
            if(m.sim==='factor'){
              const unique=[...new Set(values)].sort((a,b)=>typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b)));
              const codes=new Map(unique.map((level,i)=>[level,i+1]));
              const ref='0x'+(addr+=16).toString(16);
              factors.set(ref,unique);heap.set(ref,values.map(x=>codes.get(x)!));vars.set(f.name,{ref});
              emit(s,'Levels: '+unique.join(', '),[f.name]);break;
            }
            if(levels&&m.sim==='summary'){
              const counts=levels.map(()=>0);
              for(const code of values)counts[Number(code)-1]++;
              out.push(levels.map((v,i)=>v+' = '+counts[i]).join(', '));
              emit(s,'Factor counts');break;
            }
            if(!values.length||values.some(x=>typeof x!=='number'||!Number.isFinite(x)))throw Error('Expected a nonempty finite numeric vector');
            const numbers=values as number[];
            if(m.sim==='plot'){
              plot=numbers.slice();emit(s,'Plot '+numbers.length+' points in Console');break;
            }
            const sorted=numbers.slice().sort((a,b)=>a-b);
            const quantile=(p:number)=>{
              const pos=p*(sorted.length-1),i=Math.floor(pos);
              return sorted[i]+(pos-i)*(sorted[Math.ceil(pos)]-sorted[i]);
            };
            const stats=[quantile(0),quantile(.25),quantile(.5),aggregate('mean',numbers),quantile(.75),quantile(1)];
            out.push(['Min','Q1','Median','Mean','Q3','Max'].map((n,i)=>n+' = '+stats[i]).join(', '));
            emit(s,'Numeric summary');break;
          }
          if(m?.sim==='address'){
            if(typeof vars.get(f.target)!=='number')throw Error('Expected an integer variable '+f.target);
            pointers.set(f.pointer,f.target);vars.set(f.pointer,'&'+f.target);
            emit(s,'Reference '+f.target,[f.pointer]);break;
          }
          if(m?.sim==='store'){
            const target=pointers.get(f.pointer);
            if(!target||!vars.has(target))throw Error('Invalid pointer '+f.pointer);
            const value=ev(s.inputs.value);
            if(typeof value!=='number')throw Error('Expected a numeric value');
            vars.set(target,Math.trunc(value));emit(s,'Write through '+f.pointer,[target]);break;
          }
          if(m?.sim==='with_file'){
            const path=String(ev(s.inputs.value));
            const text=files.get(path);
            if(text===undefined)throw Error('Add '+path+' as a project text file before simulation');
            const previous=readers.get(f.file);
            readers.set(f.file,{text:text.replace(/\r\n?/g,'\n'),at:0});
            try{emit(s,'Open '+path);exec(children);}
            finally{if(previous)readers.set(f.file,previous);else readers.delete(f.file);}
            emit(s,'Close '+path);break;
          }
          if(m?.sim==='class'||s.block==='cpp.class_def'){
            const type=f.name??f.Record;
            classes.set(type,s);emit(s,'Define '+type);break;
          }
          if(m?.sim==='member'||m?.sim==='lifecycle'||s.block==='cpp.method'){
            emit(s,'Member declaration');break;
          }
          if(m?.sim==='construct'||s.block==='cpp.object'){
            const {instance,layers}=objectLayout(aliases.get(f.type)??f.type,classes);
            objects.set(f.name,instance);
            for(const layer of layers){
              for(const field of layer.fields){
                const key=field.fields.name??field.fields.field;
                instance.fields.add(key);
                const qualified=f.name+'.'+key;
                vars.set(qualified,field.inputs.value?ev(field.inputs.value):0);
                emit(field,'Initialize '+qualified,[qualified]);
              }
              if(layer.constructor)invokeMember(f.name,instance,{block:layer.constructor,params:[]},[]);
            }
            emit(s,'Construct '+f.name);break;
          }
          if(m?.sim==='member_write'){
            const key=f.object+'.'+f.field;
            if(!objects.get(f.object)?.fields.has(f.field))throw Error('Unknown field '+key);
            vars.set(key,ev(s.inputs.value));emit(s,'Set '+key,[key]);break;
          }
          if(s.block==='cpp.method_call'){
            const call=/^(\w+)\((.*)\)$/.exec(f.method);
            if(!call)throw Error('Invalid method call');
            callMethod(f.object,call[1],parseFieldArgs(call[2]).map(ev));
            emit(s,f.object+'.'+f.method);break;
          }
          if(m?.sim==='if_some'){
            const a=s.inputs.value;
            if(a.k==='var'&&a.n==='None'){emit(s,'None');break;}
            if(a.k!=='call'||a.name!=='Some'||a.args.length!==1)throw Error('Use Native Run for indirect Option values');
            const previous=vars.get(f.item),v=ev(a.args[0]);
            vars.set(f.item,v);
            try{emit(s,'Some('+show(v)+')',[f.item]);exec(children);}
            finally{if(previous===undefined)vars.delete(f.item);else vars.set(f.item,previous);}
            break;
          }
          if(m?.sim==='enum_def'){
            emit(s,'Enum '+f.Choice);
            for(const c of children){
              if(c.kind!=='custom'||custom(c.block)?.sim!=='enum_member')throw Error('Use Native Run for this enum member');
              const key=f.Choice+'.'+c.fields.option;
              vars.set(key,ev(c.inputs.value));emit(c,key,[key]);
            }
            break;
          }
          if(m?.sim==='increment'||m?.sim==='decrement'){
            const prior=vars.get(f.name);
            if(typeof prior!=='number')throw Error('Expected numeric '+f.name);
            vars.set(f.name,prior+(m.sim==='increment'?1:-1));emit(s,label,[f.name]);break;
          }
          if(m?.sim==='frame'||m?.sim==='column_assign'){
            const key=f.table+'.'+f.column;
            const a=s.inputs.value,values=list(a);
            if(values){
              const ref='0x'+(addr+=16).toString(16);
              heap.set(ref,[...values]);vars.set(key,{ref});
            }else vars.set(key,ev(a));
            emit(s,'Column '+key,[key]);break;
          }
          if(m?.sim==='pipe'){
            const a:Expr={k:'var',n:f.items};
            const value=functions.has(f.transform)?ev({k:'call',name:f.transform,args:[a]}):aggregate(f.transform,list(a)??[ev(a)]);
            out.push(String(value));emit(s,'Pipe to '+f.transform);break;
          }
          if(m?.sim==='pairs'||m?.sim==='enumerate'||m?.sim==='keys'||m?.sim==='insert_at'){
            const name=f.items??f.record;
            const items=list({k:'var',n:name});
            if(!items)throw Error('Use Native Run for non-array '+name);
            if(m.sim==='insert_at'){
              const pos=ev(s.inputs.position);
              if(typeof pos!=='number'||!Number.isInteger(pos)||pos<1||pos>items.length+1)throw Error('Invalid Lua insertion position');
              items.splice(pos-1,0,ev(s.inputs.value));emit(s,'Insert at '+pos,[name]);break;
            }
            const key=f.index??f.key;
            const saved=new Map([key,f.item].filter(Boolean).map(n=>[n,vars.get(n)]));
            emit(s,label);
            const count=items.length;
            try{
              for(let i=0;i<(m.sim==='enumerate'?items.length:count);i++){
                vars.set(key,m.sim==='keys'?String(i):i+(m.sim==='pairs'?1:0));
                if(f.item)vars.set(f.item,items[i]);
                emit(s,label+' '+i,[...saved.keys()]);
                if(body(children,label))break;
              }
            }finally{
              if(m.sim!=='enumerate')saved.forEach((v,k)=>{if(v===undefined)vars.delete(k);else vars.set(k,v);});
            }
            break;
          }
          const vals = m?.sim?.startsWith('list_') ? [] : Object.values(s.inputs).map(ev); const changed: string[] = [];
          if(m?.sim==='outer_assign'){
            const name=s.fields.name,value=vals[0];
            // A top-level R function writes through its local bindings to the global frame.
            const global=frames[0];
            if(global)global.outer.set(name,value);
            if(!frames.some(f=>f.locals.has(name)))vars.set(name,value);
            emit(s,'Assign global '+name+' = '+show(value),[name]);break;
          }
          if(m?.sim==='unless'){
            const condition=s.inputs.value;
            const logical=condition.k==='not'||condition.k==='bin'&&['==','!=','<','>','<=','>=','and','or'].includes(condition.op);
            // Ruby zero and empty strings are truthy. Boolean expressions use simulator 0/1.
            const enter=logical?!truthy(vals[0]):condition.k==='custom'&&custom(condition.block)?.sim==='falsey';
            emit(s,enter?'Unless: enter':'Unless: skip');
            if(enter)exec(s.bodies.body??[]);
            break;
          }
          if(m?.sim==='times'){
            const count=vals[0],key=s.fields.index;
            if(typeof count!=='number'||!Number.isSafeInteger(count))throw Error('times needs an integer');
            const prior=vars.get(key);
            emit(s,'Repeat '+count+' times');
            try{
              for(let i=0;i<count;i++){
                vars.set(key,i);emit(s,key+' = '+i,[key]);
                if(body(s.bodies.body??[],'times'))break;
              }
            }finally{if(prior===undefined)vars.delete(key);else vars.set(key,prior);}
            break;
          }
          if(m?.sim==='set_new'){
            const key=s.fields.items,ref='0x'+(addr+=16).toString(16);
            vars.set(key,{ref});heap.set(ref,[]);sets.set(ref,new Set());
            emit(s,'New set '+key,[key]);break;
          }
          if(m?.sim==='set_add'){
            const key=s.fields.items,v=vars.get(key);
            if(typeof v!=='object'||!sets.has(v.ref))throw Error(key+' is not a set');
            const members=sets.get(v.ref)!;
            if(!members.has(vals[0])){members.add(vals[0]);heap.get(v.ref)!.push(vals[0]);}
            emit(s,'Add '+show(vals[0])+' to '+key,[key]);break;
          }
          if (m?.sim === 'assign' || s.block === 'r.right_assign' || s.block === 'typescript.typed') {
            const value = vals[0] ?? 0;
            frames[frames.length-1]?.locals.add(s.fields.name);
            vars.set(s.fields.name, value);
            emit(s, s.fields.name + ' = ' + show(value), [s.fields.name]);
            break;
          }
          if (m?.sim?.startsWith('list_')) {
            const name = s.fields.name ?? s.fields.items;
            if(m.sim==='list_repeat'){
              const count=Number(s.fields.count),value=Number(s.fields.value);
              if(!Number.isSafeInteger(count)||count<0||count>10000||!Number.isSafeInteger(value))
                throw Error('Array repetition requires an integer value and a length between 0 and 10000');
              repeatedSlots+=count;
              if(repeatedSlots>20000)throw Error('Repeated arrays exceed the simulator memory budget');
              const ref='0x'+(addr+=16).toString(16);
              heap.set(ref,Array(count).fill(value));vars.set(name,{ref});
              emit(s,'Repeat '+value+' in '+name+' '+count+' times',[name]);break;
            }
            if (m.sim === 'list_new') { const ref = `0x${(addr += 16).toString(16)}`; heap.set(ref, (s.fields.items ?? '').split(',').filter((x) => x.trim()).map(Number)); vars.set(name, { ref }); emit(s, `new array ${name}`, [name]); break; }
            const items = list({ k: 'var', n: name }); if (!items) throw new Error(`'${name}' is not an array`);
            if (m.sim === 'list_each') {
              const key=s.fields.item,prior=vars.get(key);
              emit(s,'for each in '+name);
              try{
                for(const x of [...items]){
                  vars.set(key,x);emit(s,key+' = '+show(x),[key]);
                  if(body(Object.values(s.bodies)[0]??[],'each '+name))break;
                }
              }finally{if(s.fields.items){if(prior===undefined)vars.delete(key);else vars.set(key,prior);}}
              break;
            }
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
  try {
    exec(prog);
    for(const [name,instance] of [...objects].reverse()){
      for(const block of instance.destructors)invokeMember(name,instance,{block,params:[]},[]);
    }
  } catch (e) { if (!(e instanceof StepLimit) && !(e instanceof Signal)) throw e; /* step limit reached: keep the trace so far */ }
  return steps;
}
