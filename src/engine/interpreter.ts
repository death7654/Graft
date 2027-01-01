import {floorRemainder} from '../languages/numericPolicy';
import {LexicalScope} from './lexicalScope';
import type {FunctionModule,FunctionOwners} from '../languages/project';
import {objectLayout,type Instance,type Block,type Method} from './objects';
import {parseFieldArgs} from '../languages/arguments';
import {readRows,type Row} from '../languages/nestedArray';
import type { CollectionPolicy, CustomBlockDef, Expr, ExecutionStep, HeapObject, HeapReference, MemorySnapshot, Stmt, VariableEntry } from '../types';
type Scalar = number | string;
type Val = Scalar | HeapReference;
const truthy = (v: Scalar) => (typeof v === 'string' ? v.length > 0 : v !== 0);
const num = (v: Scalar) => (typeof v === 'number' ? v : Number(v) || 0);
class Signal { constructor(readonly kind: 'break' | 'continue') {} }
class StepLimit extends Error {}
class ReturnSignal { constructor(readonly value: Val) {} }

/** What a pack's custom blocks mean to the simulator. Packs only describe their blocks, so these are looked up by the block's key. */
export interface CustomSim { nativeOnly?: boolean; label: string; sim?: CustomBlockDef['sim']; defines?: { arg: string; type: 'int' | 'float' | 'str' | 'list' }[]; valueType?: 'int' | 'float' | 'str' | 'list'; printArg?: string }
export type CustomLookup = (block: string) => CustomSim | undefined;

/** Deterministic interpreter: records one ExecutionStep (with a memory snapshot) per executed block. */
export function runProgram(prog: Stmt[], limit = 400, custom: CustomLookup = () => undefined, inputs: string[] = [], external: Set<string> | boolean = false, files:ReadonlyMap<string,string>=new Map(),rootLabel="main()",policy:CollectionPolicy={assignment:'share'},
  modules?:{owners:FunctionOwners;entryModule:FunctionModule},language?:string): ExecutionStep[] {
  let nextInput = 0,randomState=1;
  let callId=0;
  let activeCall:ExecutionStep['call'];
  let concatenated=0;
  const add=(a:Scalar,b:Scalar):Scalar=>{
    if(typeof a==='number'&&typeof b==='number')return a+b;
    const size=String(a).length+String(b).length;
    concatenated+=size;
    if(size>262144||concatenated>4194304)throw Error('Simulator text limit reached. Check for repeated string growth.');
    return String(a)+String(b);
  };

  const classes=new Map<string,Block>(),objects=new Map<string,Instance>();
  const aliases=new Map<string,string>();
  const factors=new Map<string,Scalar[]>();
  let plot:readonly number[]|undefined;
  const pointers=new Map<string,string>();
  const readers=new Map<string,{text:string;at:number}>();
  const sets=new Map<string,Set<Scalar>>();
  const globalScope=new LexicalScope<Val>('global',undefined,prog);
  // Import mode resolves helpers in their original module. Copy mode uses
  // the same flat definition list as the generated single-file program.
  const moduleScopes=new Map<FunctionModule,LexicalScope<Val>>();
  if(modules){
    moduleScopes.set(modules.entryModule,globalScope);
    globalScope.functions.clear();
    for(const [name,fn] of modules.entryModule.bindings)globalScope.functions.set(name,fn);
  }
  const templates=new Set<string>();
  for(const s of prog){
    if(s.kind!=='custom'||s.block!=='cpp.generic_function'||custom(s.block)?.sim!=='generic_function')continue;
    const {name,argument}=s.fields;
    templates.add(s.id);
    globalScope.define({kind:'function',id:s.id,name,params:[argument],body:s.bodies.body??[]});
  }
  function definingScope(fn:Extract<Stmt,{kind:'function'}>,fallback:LexicalScope<Val>){
    const owner=modules?.owners.get(fn);
    if(!owner)return fallback;
    let scope=moduleScopes.get(owner);
    if(!scope){
      scope=new LexicalScope<Val>(owner.name);
      for(const [name,definition] of owner.bindings)scope.functions.set(name,definition);
      moduleScopes.set(owner,scope);
    }
    return scope;
  }
  let vars=globalScope;
  const heap = new Map<string, Val[]>();
  const out: string[] = []; const steps: ExecutionStep[] = []; const stack = [rootLabel]; const scopes = ['global']; let addr = 0x1000; let repeatedSlots=0;
  // A moved binding is distinct from the live reference now owned by its destination.
  const moved=new WeakSet<HeapReference>();
  const fixedArrays=new Set<string>();
  let copyBudget=20000;
  function binding(name:string){
    const value=vars.get(name);
    if(typeof value==='object'&&moved.has(value))
      throw Error("Use of moved collection '"+name+"'. Reinitialize it before reuse.");
    return value;
  }
  function copyRow(value:HeapReference,depth=0):HeapReference{
    const items=heap.get(value.ref)!;
    copyBudget-=items.length+1;
    if(copyBudget<0||depth>=128)throw Error('Collection copy exceeds the simulator memory budget');
    const ref='0x'+(addr+=16).toString(16);
    heap.set(ref,items.map(item=>typeof item==='object'?copyRow(item,depth+1):item));
    if(fixedArrays.has(value.ref))fixedArrays.add(ref);
    const levels=factors.get(value.ref);
    if(levels)factors.set(ref,levels);
    return {ref};
  }
  function transfer(expr:Expr,destination?:HeapReference):Val{
    const value=resolveValue(expr);
    if(typeof value!=='object'||policy.assignment==='share')return value;
    if(policy.assignment==='fixed')throw Error('C arrays require an explicit element copy.');
    if(policy.assignment==='copy'||fixedArrays.has(value.ref))return copyRow(value);
    if(expr.k==='idx')throw Error('Cannot move a vector out of an indexed collection. Borrow or clone the row in native code.');
    if(destination?.ref===value.ref)throw Error('Cannot move a vector into itself.');
    if(expr.k==='var'){
      const old={ref:value.ref};
      moved.add(old);
      vars.update(expr.n,old);
    }
    return value;
  }
  const collection = (e: Expr) => {
    if(e.k!=='var'&&e.k!=='idx')return null;
    const v=resolveValue(e);
    return typeof v==='object'?heap.get(v.ref)??null:null;
  };
  // Scalar operations must not turn row references into zero or an address.
  const flat=(items:Val[]):Scalar[]=>{
    if(!items.every((item):item is Scalar=>typeof item!=='object'))
      throw Error('This operation requires a flat array. Select a row first.');
    return items;
  };
  const list=(e:Expr)=>{
    const items=e.k==='var'?collection(e):null;
    return items?flat(items):null;
  };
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
  const arrayIndex=(index:Scalar,length:number,name:string)=>{
    if(typeof index!=='number'||!Number.isSafeInteger(index))
      throw Error(`Index for '${name}' must be a whole number`);
    const offset=policy.negativeIndex&&index<0?length+index:index;
    if(offset<0||offset>=length)throw Error(`Index ${index} is outside '${name}'`);
    return offset;
  };
  // Preserve references when passing a collection or selecting a nested row.
  // Evaluate each index once, in source order, including calls with side effects.
  function ev(e:Expr):Scalar {
    const value=resolveValue(e);
    return typeof value==='object'?heap.get(value.ref)!.length:value;
  }
  function resolveValue(e:Expr):Val {
    switch(e.k){
      case 'num': case 'str': return e.v;
      case 'var': return binding(e.n)??0;
      case 'idx': {
        const parent=resolveValue(e.a);
        const index=ev(e.b);
        if(typeof parent==='object'){
          const items=heap.get(parent.ref)!;
          return items[arrayIndex(index,items.length,e.a.k==='var'?e.a.n:'array')];
        }
        return typeof parent==='string'?parent[Math.trunc(num(index))]??'':0;
      }
      case 'not': return +!truthy(ev(e.a));
      case 'len': {
        const v=resolveValue(e.a);
        return typeof v==='object'?heap.get(v.ref)!.length:typeof v==='string'?v.length:0;
      }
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
        if(method&&objects.has(receiver))return callMethod(receiver,method,e.args.map(resolveValue));
        const definition=vars.lookup(e.name,e.args.length); if (!definition) {
          const op = math.get(e.name.replace(/^(math|Math|std)\./, ''));
          if (op) return op(...e.args.map(a => num(ev(a))));
          if (external || e.name.includes('.')) throw new Error('Use Native Run for external call ' + e.name);
        }
        if (scopes.length >= 128) throw new Error('Simulator recursion limit reached. Check the base case.');
        if(!definition)throw Error("Unknown function '"+e.name+"'");
        const {fn,scope}=definition;
        const args=e.args.map(resolveValue);
        if(templates.has(fn.id)&&args.some(v=>typeof v==='object'))throw Error('Use Native Run for object template arguments.');
        if(args.length!==fn.params.length)
          throw Error(e.name+'() expects '+fn.params.length+' argument(s), got '+args.length);
        const caller=vars;
        vars=new LexicalScope(e.name,definingScope(fn,scope),fn.body);
        fn.params.forEach((p,i)=>vars.set(p,args[i]));
        const outerCall=activeCall;
        activeCall={id:++callId,name:e.name,parent:outerCall?.id,depth:(outerCall?.depth??-1)+1,
          arguments:args.slice(0,8).map(a=>typeof a==='object'?a.ref:String(a).slice(0,40)).join(', ')+(args.length>8?', …':'')};
        stack.push(e.name+'()');
        scopes.push(e.name);
        try{
          exec(fn.body);
          return 0;
        }catch(error){
          if(error instanceof ReturnSignal)return error.value;
          throw error;
        }finally{
          activeCall=outerCall;
          scopes.pop();
          stack.pop();
          vars=caller;
        }
      }
      case 'bin': {
        const a = ev(e.a);
        if (e.op === 'and' && !truthy(a)) return 0;
        if (e.op === 'or' && truthy(a)) return 1;
        const b = ev(e.b);
        switch (e.op) {
          case '+': return add(a,b);
          case '-': return num(a) - num(b); case '*': return num(a) * num(b);
          case '/':
            if(!num(b))throw Error('Division by zero. Check the divisor or use Native Run for runtime-specific behavior.');
            return Number.isInteger(a)&&Number.isInteger(b)?Math.trunc(num(a)/num(b)):num(a)/num(b);
          case '%': {
            const divisor=num(b);
            if(!divisor)throw Error('Modulo by zero. Check the divisor.');
            const remainder=num(a)%divisor;
            const floorModulo=floorRemainder(language);
            return floorModulo&&remainder!==0&&Math.sign(remainder)!==Math.sign(divisor)?remainder+divisor:remainder;
          }
          case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b);
          case '!=': return +(a !== b); case 'and': return +(truthy(a) && truthy(b)); case 'or': return +(truthy(a) || truthy(b));
          default: return +(a === b);
        }
      }
    }
  };
  const show = (v: Val) => typeof v==='object'?'→ '+v.ref:typeof v === 'string' ? `"${v}"` : String(v);
  function formatArray(root:HeapReference){
    const path=new Set<string>();
    let remaining=10001,characters=262144;
    function format(value:Val):string{
      if(--remaining<0||path.size>128)throw Error('Simulator array display limit reached. Print a smaller slice.');
      if(typeof value!=='object'){
        const text=typeof value==='string'?JSON.stringify(value):String(value);
        characters-=text.length;
        if(characters<0)throw Error('Simulator text limit reached while printing an array.');
        return text;
      }
      if(path.has(value.ref))return '[...]';
      path.add(value.ref);
      const text='['+heap.get(value.ref)!.map(format).join(', ')+']';
      path.delete(value.ref);
      return text;
    }
    return format(root);
  }
  // Rows are shared between trace frames until the simulator writes to them.
  // Replacing a heap binding naturally creates a new cache key.
  const snapshots=new WeakMap<Val[],HeapObject>();
  const snap = (changed: string[]): MemorySnapshot => {
    const variables: VariableEntry[] = [...vars.visible()].map(([name,v,scope]) => ({name,scope, changed: changed.includes(name),
      type: typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'float') : typeof v === 'string' ? 'str' : 'list',
      value:typeof v==='object'&&moved.has(v)?'moved':show(v),
      ...(pointers.has(name)&&v==='&'+pointers.get(name)?{pointerTarget:pointers.get(name)}:{}),
      ref:typeof v==='object'&&!moved.has(v)?v.ref:undefined }));
    const h:HeapObject[]=[];
    for(const [id,items] of heap){
      let row=snapshots.get(items);
      if(!row||row.id!==id){
        row={id,kind:'array',items:[...items]};
        snapshots.set(items,row);
      }
      h.push(row);
    }
    return { variables, heap: h, slotsUsed: variables.length + h.reduce((n, o) => n + o.items.length, 0) };
  };
  let lastOutput: string[] = [];
  let loopDepth=0;
  const emit = (s: Stmt, label: string, changed: string[] = []) => {
    if (steps.length >= limit) throw new StepLimit('step limit');
    // Output is append-only. Share unchanged prefixes between adjacent steps.
    if (out.length !== lastOutput.length) lastOutput = [...out];
    steps.push({ ...(activeCall?{call:activeCall}:{}),...(loopDepth?{inLoop:true}:{}),plot,index: steps.length, blockId: s.id, label, stack: [...stack], memory: snap(changed), output: lastOutput });
  };
  /** Runs a loop body; `break` leaves the loop, `continue` skips to the next round. Returns true when the loop should stop. */
  const body = (ss: Stmt[], frame: string): boolean => {
    loopDepth++;
    stack.push(frame);
    try { exec(ss); return false; }
    catch (e) { if (e instanceof Signal) return e.kind === 'break'; throw e; }
    finally { stack.pop();loopDepth--; }
  };
  // A loop can run without emitting a step (e.g. nested empty repeats).
  let budget = Math.max(10000, limit * 100);
  function invokeMember(name:string,instance:Instance,method:Method,args:Val[]):Val{
    if(method.params.length!==args.length)throw Error('Wrong number of method arguments');
    if(scopes.length>=128)throw Error('Simulator recursion limit reached');
    const before=vars;
    const label=name+'.'+(method.block.fields.signature??method.block.block);
    vars=new LexicalScope(label,globalScope,method.block.bodies.body);
    stack.push(label);scopes.push(label);
    try{
      for(const field of instance.fields)vars.set(field,before.get(name+'.'+field)!);
      method.params.forEach((p,i)=>vars.set(p,args[i]));
      emit(method.block,label);
      exec(method.block.bodies.body??[]);
      return 0;
    }catch(error){
      if(error instanceof ReturnSignal)return error.value;
      throw error;
    }finally{
      for(const field of instance.fields)if(!method.params.includes(field))before.update(name+'.'+field,vars.get(field)!);
      vars=before;
      stack.pop();scopes.pop();
    }
  }
  function callMethod(name:string,key:string,args:Val[]){
    const instance=objects.get(name);
    const method=instance?.methods.get(key);
    if(!instance||!method)throw Error('Use Native Run for '+name+'.'+key);
    return invokeMember(name,instance,method,args);
  }
  const exec = (ss: Stmt[]) => {
    if (--budget < 0) throw Error('Simulator operation budget exceeded. Reduce the input size.');
    const locals:{name:string;instance:Instance;prior?:Instance;fields:Map<string,Val|undefined>}[]=[];
    try{
    for (const s of ss) {
      if(s.sourceScope==='definition')continue;
      switch (s.kind) {
        case 'function': emit(s, `def ${s.name}(${s.params.join(', ')})`); break;
        case 'invoke': { ev({ k: 'call', name: s.name, args: s.args }); emit(s, `${s.name}()`); break; }
        case 'return': { const v = s.value ? resolveValue(s.value) : 0; emit(s, `return ${show(v)}`); if(steps.length)steps[steps.length-1].returned=show(v); throw new ReturnSignal(v); }
        case 'set': { const v = transfer(s.value); vars.set(s.name, v); emit(s, `${s.name} = ${show(v)}`, [s.name]); break; }
        case 'change': {
          const cur = binding(s.name); const base: Scalar = cur === undefined || typeof cur === 'object' ? 0 : cur; const d = ev(s.value);
          const v = add(base,d); vars.update(s.name, v); emit(s, `${s.name} += ${show(d)}  →  ${show(v)}`, [s.name]); break;
        }
        case 'print': { const v=resolveValue(s.value); out.push(typeof v==='object'?formatArray(v):String(v)); emit(s, `print ${show(v)}`); break; }
        case 'push': {
          let v = binding(s.name);
          if (typeof v !== 'object') { v = { ref: `0x${(addr += 16).toString(16)}` }; heap.set(v.ref, []); vars.set(s.name, v); }
          if(fixedArrays.has(v.ref))throw Error('Cannot push onto a fixed-length array.');
          const x=transfer(s.value,v);
          const items=heap.get(v.ref)!;
          items.push(x);
          snapshots.delete(items);
          emit(s, `${s.name}.push(${show(x)})`, [s.name]); break;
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
            const values=collection(call?call.args[0]??{k:'num',v:0}:s.to);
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
          if(m?.sim==='vector_clone'||m?.sim==='vector_take'){
            const vector=binding(f.source);
            if(typeof vector!=='object'||fixedArrays.has(vector.ref))throw Error('Expected a vector named '+f.source);
            if(m.sim==='vector_clone')vars.set(f.name,copyRow(vector));
            else{
              const ref='0x'+(addr+=16).toString(16);
              heap.set(ref,[]);
              vars.update(f.source,{ref});
              vars.set(f.name,vector);
            }
            emit(s,label,m.sim==='vector_take'?[f.source,f.name]:[f.name]);
            break;
          }
          if(m?.sim==='generic_function'){emit(s,'Template '+f.name);break;}
          if(m?.sim==='declaration'||s.block==='cpp.access'||s.block==='cpp.member'||m?.sim==='enum_member'){
            emit(s,'Declaration: '+label);break;
          }
          if(m?.sim==='alias'){
            aliases.set(f.alias,aliases.get(f.type)??f.type);
            emit(s,'Alias '+f.alias+' for '+f.type);break;
          }
          if(m?.sim==='namespace'){
            const parent=vars;
            const space=parent.namespace(f.space);
            for(const c of children)if(c.kind==='function')space.define(c);
            vars=space;
            try{
              for(const c of children){
                if(c.kind==='function')continue;
                if(c.kind==='custom'&&c.block==='cpp.class_def')classes.set(f.space+'::'+c.fields.name,c);
                else exec([c]);
              }
            }finally{vars=parent;}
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
            const fields=new Map<string,Val|undefined>();
            if(s.block.startsWith('cpp.'))locals.push({name:f.name,instance,prior:objects.get(f.name),fields});
            objects.set(f.name,instance);
            for(const layer of layers){
              for(const field of layer.fields){
                const key=field.fields.name??field.fields.field;
                instance.fields.add(key);
                const qualified=f.name+'.'+key;
                if(!fields.has(qualified))fields.set(qualified,vars.locals.get(qualified));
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
            const previous=vars.locals.get(f.item),v=ev(a.args[0]);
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
            vars.update(f.name,prior+(m.sim==='increment'?1:-1));emit(s,label,[f.name]);break;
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
            const value=vars.lookup(f.transform)?ev({k:'call',name:f.transform,args:[a]}):aggregate(f.transform,list(a)??[ev(a)]);
            out.push(String(value));emit(s,'Pipe to '+f.transform);break;
          }
          if(m?.sim==='pairs'||m?.sim==='enumerate'||m?.sim==='keys'||m?.sim==='insert_at'){
            const name=f.items??f.record;
            const items=collection({k:'var',n:name});
            if(!items)throw Error('Use Native Run for non-array '+name);
            if(m.sim==='insert_at'){
              const pos=ev(s.inputs.position);
              if(typeof pos!=='number'||!Number.isInteger(pos)||pos<1||pos>items.length+1)throw Error('Invalid Lua insertion position');
              items.splice(pos-1,0,resolveValue(s.inputs.value));
              snapshots.delete(items);
              emit(s,'Insert at '+pos,[name]);break;
            }
            const key=f.index??f.key;
            const saved=new Map([key,f.item].filter(Boolean).map(n=>[n,vars.locals.get(n)]));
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
          const assigning=m?.sim==='assign'||m?.sim==='outer_assign'||s.block==='r.right_assign'||s.block==='typescript.typed';
          const vals = assigning||m?.sim?.startsWith('list_') ? [] : Object.values(s.inputs).map(ev); const changed: string[] = [];
          if(m?.sim==='outer_assign'){
            const name=s.fields.name,value=transfer(s.inputs.value);
            const target=vars.parent?.owner(name)??globalScope;
            target.set(name,value);
            emit(s,'Assign '+target.label+' '+name+' = '+show(value),vars.owner(name)===target?[name]:[]);break;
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
            const prior=vars.locals.get(key);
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
            if(!members.has(vals[0])){
              members.add(vals[0]);
              const items=heap.get(v.ref)!;
              items.push(vals[0]);
              snapshots.delete(items);
            }
            emit(s,'Add '+show(vals[0])+' to '+key,[key]);break;
          }
          if (m?.sim === 'assign' || s.block === 'r.right_assign' || s.block === 'typescript.typed') {
            const value = transfer(s.inputs.value);

            vars.set(s.fields.name, value);
            emit(s, s.fields.name + ' = ' + show(value), [s.fields.name]);
            break;
          }
          if (m?.sim?.startsWith('list_')) {
            const name = s.fields.name ?? s.fields.items;
            if(m.sim==='list_nested'){
              const literal=readRows(s.fields.items);
              if(policy.assignment==='fixed'&&(!literal.rectangular||literal.dimensions.includes(0)))
                throw Error('C arrays need rectangular, nonempty rows');
              repeatedSlots+=literal.slots;
              if(repeatedSlots>20000)throw Error('Nested arrays exceed the simulator memory budget');
              const allocate=(row:Row):HeapReference=>{
                const ref='0x'+(addr+=16).toString(16);
                if(policy.assignment==='fixed')fixedArrays.add(ref);
                const items:Val[]=[];
                heap.set(ref,items);
                for(const item of row)items.push(typeof item==='number'?item:allocate(item));
                return {ref};
              };
              vars.set(name,allocate(literal.row));
              emit(s,'Create '+literal.depth+'D array '+name,[name]);
              break;
            }
            if(m.sim==='list_repeat'){
              const count=Number(s.fields.count),value=Number(s.fields.value);
              if(!Number.isSafeInteger(count)||count<0||count>10000||!Number.isSafeInteger(value))
                throw Error('Array repetition requires an integer value and a length between 0 and 10000');
              repeatedSlots+=count;
              if(repeatedSlots>20000)throw Error('Repeated arrays exceed the simulator memory budget');
              const ref='0x'+(addr+=16).toString(16);
              heap.set(ref,Array(count).fill(value));vars.set(name,{ref});
              if(policy.assignment==='move')fixedArrays.add(ref);
              emit(s,'Repeat '+value+' in '+name+' '+count+' times',[name]);break;
            }
            if (m.sim === 'list_new') { const ref = `0x${(addr += 16).toString(16)}`; heap.set(ref, (s.fields.items ?? '').split(',').filter((x) => x.trim()).map(Number)); vars.set(name, { ref }); emit(s, `new array ${name}`, [name]); break; }
            const target=binding(name);
            if(typeof target!=='object')throw new Error(`'${name}' is not an array`);
            const items=heap.get(target.ref)!;
            if (m.sim === 'list_each') {
              const key=s.fields.item,prior=vars.locals.get(key);
              emit(s,'for each in '+name);
              try{
                for(const x of [...items]){
                  vars.set(key,x);emit(s,key+' = '+show(x),[key]);
                  if(body(Object.values(s.bodies)[0]??[],'each '+name))break;
                }
              }finally{if(s.fields.items){if(prior===undefined)vars.delete(key);else vars.set(key,prior);}}
              break;
            }
            if (m.sim === 'list_set') {
              const i=arrayIndex(ev(s.inputs.index),items.length,name);
              items[i]=transfer(s.inputs.value,target);
            }
            else if (m.sim === 'list_pop') {
              if(fixedArrays.has(target.ref))throw Error('Cannot pop from a fixed-length array.');
              items.pop();
            }
            else flat(items).sort((a, b) => num(a) - num(b));
            snapshots.delete(items);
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
    }finally{
      // The owning scope is still active during normal exit, return, break and continue.
      for(const {name,instance,prior,fields} of locals.reverse()){
        for(const block of instance.destructors)invokeMember(name,instance,{block,params:[]},[]);
        if(prior)objects.set(name,prior);else objects.delete(name);
        for(const [key,value] of fields){
          if(value===undefined)vars.delete(key);else vars.set(key,value);
        }
      }
    }
  };

  try {
    exec(prog);
    for(const [name,instance] of [...objects].reverse()){
      for(const block of instance.destructors)invokeMember(name,instance,{block,params:[]},[]);
    }
  } catch (e) { if (!(e instanceof StepLimit) && !(e instanceof Signal)) throw e; /* step limit reached: keep the trace so far */ }
  return steps;
}
