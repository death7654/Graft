import {useState} from 'react';
import type {ExecutionStep} from '../../types';
import './replay.css';

export function useReplay(steps:ExecutionStep[],index:number,seek:(n:number)=>void){
  const [saved,save]=useState<{trace:ExecutionStep[];marks:number[]}>();
  const [quiet,setQuiet]=useState(()=>{
    try{
      const pref=localStorage.getItem('graft-replay-motion');
      if(pref)return pref==='quiet';
    }catch{/* Storage may be disabled. */}
    return typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const marks=saved?.trace===steps?saved.marks:[];
  const toggle=(step:number)=>save({trace:steps,marks:marks.includes(step)?
    marks.filter(n=>n!==step):[...marks,step].sort((a,b)=>a-b)});
  return {quiet,controls:<section className="replay-tools" aria-label="Playback settings">
    <label><input type="checkbox" checked={quiet} onChange={e=>{
      const next=e.target.checked;
      setQuiet(next);
      try{localStorage.setItem('graft-replay-motion',next?'quiet':'full');}catch{/* Session only. */}
    }}/> Reduce motion</label>
    <div>
      <button className="btn" disabled={index<0} onClick={()=>seek(-1)}>Rewind</button>
      <button className="btn" disabled={!steps[index]} aria-pressed={marks.includes(index)}
        onClick={()=>toggle(index)}>{marks.includes(index)?'Remove bookmark':'Bookmark step'}</button>
    </div>
    {marks.length>0&&<details open>
      <summary>Bookmarks for this trace ({marks.length})</summary>
      <div className="replay-marks">{marks.map(n=><button className="btn" key={n}
        aria-current={index===n?'step':undefined} onClick={()=>seek(n)}>
        {n+1}. {steps[n].label}
      </button>)}</div>
      <button className="btn" onClick={()=>save(undefined)}>Clear bookmarks</button>
    </details>}
  </section>};
}
