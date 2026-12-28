import { useMemo, useState } from 'react';
import { hotspots,traceTarget } from '../../analysis/trace';
import type { ExecutionStep } from '../../types';

export function TraceTools({steps,idx,seek}:{steps:ExecutionStep[];idx:number;seek:(i:number)=>void}) {
  const [watch,setWatch]=useState('');
  const [guess,setGuess]=useState('');
  const hot=useMemo(()=>hotspots(steps).slice(0,5),[steps]);
  const names=useMemo(()=>Array.from(new Set(steps.flatMap(s=>s.memory.variables.map(v=>v.name)))),[steps]);
  const name=names.includes(watch)?watch:names[0];
  const value=steps[idx]?.memory.variables.find(v=>v.name===name)?.value;
  const next=traceTarget(steps,idx,'change',name);
  const actual=steps[next]?.memory.variables.find(v=>v.name===name)?.value;
  const over=traceTarget(steps,idx,'over'), out=traceTarget(steps,idx,'out');
  return <section className="form entry-settings">
    <div><button className="btn" disabled={over<0} onClick={()=>seek(over)}>Step over</button>
      <button className="btn" disabled={out<0} onClick={()=>seek(out)}>Leave frame</button></div>
    {name && <>
      <label>Watch variable<select value={name} onChange={e=>{setWatch(e.target.value);setGuess('');}}>
        {names.map(n=><option key={n}>{n}</option>)}</select></label>
      <code>{name} = {value??'out of scope'}</code>
      {next>=0 && <>
        <input placeholder="Predict the next value" aria-label="Predict the next value" value={guess} onChange={e=>setGuess(e.target.value)}/>
        {guess && <small role="status">{guess===(actual??'out of scope')?'Correct':'Try again or step to reveal'}</small>}
        <button className="btn" onClick={()=>{seek(next);setGuess('');}}>Next change</button>
      </>}
    </>}
    <details><summary>Most visited blocks</summary>
      <p className="hint">Counts from {steps.length} recorded steps{steps.length>=400?' (trace limit reached)':''}.</p>
      {hot.map(h=><button className="item" key={h.id} onClick={()=>seek(h.first)}>{h.count} &times; {steps[h.first].label}</button>)}
    </details>
  </section>;
}
