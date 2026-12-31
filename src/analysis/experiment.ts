import type { CollectionPolicy, ExecutionStep, Stmt } from '../types';
import { runProgram } from '../engine/interpreter';
import { simLookup } from '../languages/customInfo';

export function compareFrames(a: ExecutionStep,b: ExecutionStep) {
  function cells(step:ExecutionStep) {
    const map=new Map<string,string>();
    for(const v of step.memory.variables) map.set(v.scope+' / '+v.name,v.value);
    for(const item of step.memory.heap) item.items.forEach((value,i)=>map.set(item.id+'['+i+']',JSON.stringify(value)));
    return map;
  }
  const left=cells(a),right=cells(b);
  return Array.from(new Set([...left.keys(),...right.keys()]),name=>({name,before:left.get(name),after:right.get(name)}))
    .filter(row=>row.before!==row.after);
}

export function inputSites(program:Stmt[]) {
  return program.flatMap((s,i)=>s.kind==='set' && s.value.k==='num' ? [{i,name:s.name,value:s.value.v}] : []);
}

// Run a bounded experiment on an immutable copy. Time includes snapshot construction.
export function experiment(program:Stmt[],index:number,size:number,inputs:string[]=[],collections?:CollectionPolicy,language?:string) {
  if(!Number.isSafeInteger(size)||size<1||size>65536) throw Error('Choose a size between 1 and 65536.');
  const stmt=program[index];
  if(stmt?.kind!=='set'||stmt.value.k!=='num') throw Error('Choose a numeric assignment.');
  const copy=program.slice();
  copy[index]={...stmt,value:{k:'num',v:size}};
  const start=performance.now();
  const steps=runProgram(copy,401,simLookup,inputs.slice(),false,undefined,undefined,collections,undefined,language);
  const ms=performance.now()-start;
  const truncated=steps.length>400;
  const visible=steps.slice(0,400);
  return {size,ms,count:visible.length,peak:Math.max(0,...visible.map(s=>s.memory.slotsUsed)),
    truncated,partial:visible.some(s=>/Skipped |not simulated|Native Run/.test(s.label)),
    last:visible[visible.length-1]?.output.slice(-1)[0]};
}

export function fuzzyMatch(text:string,query:string) {
  let cursor=0;
  for(const c of query.toLowerCase().replace(/\s/g,'')) {
    const i=text.indexOf(c,cursor);
    if(i<0)return false;
    cursor=i+1;
  }
  return true;
}
