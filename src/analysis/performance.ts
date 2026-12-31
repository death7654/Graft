import { growth, type Complexity } from './complexity';
import { experiment } from './experiment';
import type { ExecutionStep } from '../types';

export type Trial = ReturnType<typeof experiment>;
export type Baseline = { key:string; rows:Trial[] };
export const complete = (r:Trial) => !r.partial && !r.truncated;

// Calibrate setup and per-unit costs on the first two sizes. Hold back the rest.
export function compareGrowth(cost:Complexity, rows:Trial[]) {
  const usable=rows.filter(complete);
  const insufficient={message:'Need three complete sizes with a known, finite model.',points:[] as number[]};
  if(usable.length<3 || cost.unknown)return insufficient;
  const units=usable.map(r=>growth(cost,r.size)??NaN);
  if(!units.every(Number.isFinite))return insufficient;
  const [a,b]=units;
  const constant=!cost.degree&&!cost.log&&!cost.exp;
  if(!constant && (b<=a || usable[1].count<=usable[0].count))
    return {...insufficient,message:'No measurable increase between calibration sizes. Try a larger start.'};
  const slope=constant?0:(usable[1].count-usable[0].count)/(b-a);
  const points=units.map(x=>usable[0].count+(x-a)*slope);
  if(!points.every(Number.isFinite))return insufficient;
  const errors=points.slice(2).map((p,i)=>Math.abs(p-usable[i+2].count)/Math.max(1,usable[i+2].count));
  const worst=Math.max(...errors);
  return {points,message:(worst<=0.15?'Close fit':'Mismatch')+' across '+errors.length+
    ' held-out size(s). Largest prediction error '+(100*worst).toFixed(1)+'%. '+(errors.length===1?'Limited evidence.':'')};
}

export function profile(steps:ExecutionStep[]) {
  const blocks=new Map<string,{id:string;label:string;first:number;hits:number}>();
  const functions=new Map<string,{name:string;calls:Set<number>;own:number;depth:number}>();
  let peak=0,peakAt=0;
  steps.forEach((s,i)=>{
    if(s.memory.slotsUsed>peak){peak=s.memory.slotsUsed;peakAt=i;}
    if(s.blockId){
      const block=blocks.get(s.blockId)??{id:s.blockId,label:s.label,first:i,hits:0};
      block.hits++;
      blocks.set(s.blockId,block);
    }
    if(s.call){
      const {id,name,depth}=s.call;
      const row=functions.get(name)??{name,calls:new Set<number>(),own:0,depth:0};
      row.calls.add(id);
      row.own++;
      row.depth=Math.max(row.depth,depth+1);
      functions.set(name,row);
    }
  });
  return {peak,peakAt,blocks:[...blocks.values()].sort((a,b)=>b.hits-a.hits),
    functions:[...functions.values()].sort((a,b)=>b.own-a.own)};
}

export async function sweep(signal:AbortSignal,run:(size:number)=>Trial,start:number,onRow:(row:Trial)=>void) {
  for(let i=0;i<5;i++){
    const samples:Trial[]=[];
    for(let j=0;j<3;j++){
      await new Promise(resolve=>setTimeout(resolve,0));
      if(signal.aborted)return;
      const sample=run(start*2**i);
      samples.push(sample);
      if(!complete(sample))break;
    }
    const last=samples[samples.length-1];
    if(!complete(last)){onRow(last);continue;}
    const unstable=samples.some(r=>r.count!==last.count||r.peak!==last.peak||r.last!==last.last);
    onRow({...last,partial:unstable,ms:samples.map(r=>r.ms).sort((a,b)=>a-b)[1]});
  }
}
