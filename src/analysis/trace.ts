import type { ExecutionStep } from '../types';
export function traceTarget(steps:ExecutionStep[],at:number,action:'over'|'out'|'change',watch='') {
  const current=steps[at];
  const baseline=current?.memory.variables.find(v=>v.name===watch)?.value;
  const depth=current?.stack.length ?? 1;
  for (let i=at+1;i<steps.length;i++) {
    const step=steps[i];
    if (action==='change' ? step.memory.variables.find(v=>v.name===watch)?.value!==baseline :
        action==='over' ? step.stack.length<=depth : step.stack.length<depth) return i;
  }
  return -1;
}
export function hotspots(steps:ExecutionStep[]) {
  const byId=new Map<string,{id:string;count:number;first:number}>();
  steps.forEach((s,first)=>{
    const hit=byId.get(s.blockId);
    if (hit) hit.count++;
    else byId.set(s.blockId,{id:s.blockId,count:1,first});
  });
  return [...byId.values()].sort((a,b)=>b.count-a.count);
}
