import type {ExecutionStep,TraceCall} from '../types';

type Frame={call:TraceCall;step:number;events:{step:number;label:string}[]};
export function frameHistory(steps:ExecutionStep[]){
  const frames=new Map<number,Frame>();
  steps.forEach(({call,memory,returned},step)=>{
    if(!call)return;
    let frame=frames.get(call.id);
    if(!frame){
      frame={call,step,events:[]};
      frames.set(call.id,frame);
    }
    const changes=memory.variables.filter(v=>v.changed).map(v=>v.name+' = '+v.value);
    if(returned!==undefined)changes.push('Return '+returned);
    if(changes.length)frame.events.push({step,label:changes.join(', ')});
  });
  return Array.from(frames.values()).sort((a,b)=>a.call.id-b.call.id);
}
