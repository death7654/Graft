import {useMemo,useState} from 'react';
import type {ExecutionStep} from '../../types';
import {history} from './curriculum';

export function History({steps,index,seek}:{steps:ExecutionStep[];index:number;seek:(i:number)=>void}){
  const [choice,choose]=useState('');
  const names=useMemo(()=>Array.from(new Set(steps.flatMap(s=>s.memory.variables.map(v=>v.name)))),[steps]);
  const name=names.includes(choice)?choice:names[0];
  const changes=useMemo(()=>name?history(steps,name):[],[steps,name]);
  const calls=useMemo(()=>{
    const first=new Map<number,{step:number;call:NonNullable<ExecutionStep['call']>}>();
    steps.forEach(({call},i)=>{if(call&&!first.has(call.id))first.set(call.id,{step:i,call});});
    return Array.from(first.values()).sort((a,b)=>a.call.id-b.call.id);
  },[steps]);
  if(!name&&!calls.length)return null;
  const active=changes.filter(v=>v.step<=index).length-1;
  return <section className="value-history">
    {name&&<><label>Variable history<select value={name} onChange={e=>choose(e.target.value)}>
      {names.map(v=><option key={v}>{v}</option>)}
    </select></label>
    <div className="history-track" aria-label="Value changes" role="group">
      {changes.map((v,i)=><button key={v.step} aria-current={i===active?'step':undefined}
        title={'Step '+(v.step+1)+' · '+v.scope} onClick={()=>seek(v.step)}>
        <small>{v.step+1}</small><code>{v.value}</code>
      </button>)}
    </div></>}
    {calls.length>0&&<details open={calls.length<=8}>
      <summary>Function calls ({calls.length})</summary>
      <ol className="call-tree">
        {calls.map(({call,step})=><li key={call.id} style={{marginLeft:Math.min(call.depth,8)*10}}>
          <button className="btn" aria-current={steps[index]?.call?.id===call.id?'step':undefined}
            title={'First recorded step '+(step+1)} onClick={()=>seek(step)}>
            {call.name}({call.arguments})
          </button>
        </li>)}
      </ol>
    </details>}
  </section>;
}
