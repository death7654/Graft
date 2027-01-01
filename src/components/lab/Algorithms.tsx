import {useEffect,useMemo,useState} from 'react';
import {algorithmTrace,lessons,type Lesson,type Frame} from '../../analysis/algorithmTrace';

function Diagram({frame,edges,mode}:{frame:Frame;edges:[number,number][];mode:Lesson}){
  const network=mode==='Graph search'||mode==='Tree traversal';
  const state=(i:number)=>frame.active.includes(i)?'current':frame.done.includes(i)?'past':'';
  if(!network)return <div className="algo-array">
    {frame.values.map((v,i)=><div key={i} data-state={state(i)}>
      <small>{mode==='Factorial'?'call':i}</small><strong>{mode==='Factorial'?v+'!':v}</strong>
    </div>)}
  </div>;
  const points=frame.values.map((_,i)=>{
    if(mode==='Graph search'){
      const angle=2*Math.PI*i/frame.values.length;
      return {x:240+192*Math.sin(angle),y:155-126*Math.cos(angle)};
    }
    const width=2**Math.floor(Math.log2(i+1));
    return {x:480*(i+1.5-width)/width,y:32+80*Math.log2(width)};
  });
  return <svg viewBox="0 0 480 310" role="img" aria-label={mode+' with values '+frame.values.join(', ')}>
    {edges.map(([a,b])=><line key={a+'-'+b} x1={points[a].x} y1={points[a].y} x2={points[b].x} y2={points[b].y}
      stroke={frame.active.includes(a)&&frame.active.includes(b)?'var(--acc)':'var(--mute)'} strokeWidth="2"/>)}
    {points.map(({x,y},i)=><g key={i} transform={'translate('+x+' '+y+')'} data-state={state(i)}>
      <circle r="21" stroke="currentColor" fill="var(--side)"/>
      <text textAnchor="middle" y="5" fill="currentColor" fontSize="15">{frame.values[i]}</text>
    </g>)}
  </svg>;
}

function Demonstration({mode}:{mode:Lesson}){
  const factorial=mode==='Factorial',graph=mode==='Graph search',search=mode==='Binary search';
  const [text,edit]=useState(factorial?'5':'8, 3, 6, 1, 9, 4, 7');
  const [target,setTarget]=useState(search?6:0);
  const [at,seek]=useState(0);
  const [playing,play]=useState(false);
  const [delay,speed]=useState(850);
  const jump=(i:number)=>{play(false);seek(i);};
  const data=useMemo(()=>{
    const parts=text.trim().split(/[\s,]+/);
    if(parts.length>15||!parts.every(v=>/^-?\d{1,2}$/.test(v))||factorial&&parts.length!==1)return;
    const input=parts.map(Number);
    if(factorial&&(input[0]<0||input[0]>12))return;
    return {...algorithmTrace(mode,input,target),input};
  },[mode,target,text,factorial]);
  const last=(data?.frames.length??1)-1;
  useEffect(()=>{
    if(!playing)return;
    if(at>=last){play(false);return;}
    const timer=setTimeout(()=>seek(at+1),delay);
    return ()=>clearTimeout(timer);
  },[at,last,delay,playing]);
  const frame=data?.frames[at];
  return <div className="algorithm-demo">
    <label>{factorial?'Number from 0 to 12':'Values · up to 15 integers from −99 to 99'}
      <input value={text} maxLength={90} onChange={e=>{jump(0);edit(e.target.value);if(graph)setTarget(0);}}/>
    </label>
    {search&&<label>Find<input type="number" value={target} onChange={e=>{jump(0);setTarget(Number(e.target.value));}}/></label>}
    {graph&&data&&<label>Start node<select value={target} onChange={e=>{jump(0);setTarget(Number(e.target.value));}}>
      {data.input.map((v,i)=><option key={i} value={i}>{i+1} · {v}</option>)}
    </select></label>}
    {data&&frame?<>
      <div className="algo-stage"><Diagram frame={frame} edges={data.edges} mode={mode}/></div>
      <small>Outlined · current {search?' / Shaded · discarded':factorial?' / Last call on the right':' / Shaded · processed'}</small>
      <h3 aria-live="polite">{frame.note}</h3>
      {frame.detail&&<p>{frame.detail}</p>}
      <div className="algo-stats"><strong>Step {at+1} of {last+1}</strong>
        {Object.entries(frame.counts).map(([key,n])=><span key={key}>{key} <b>{n}</b></span>)}
      </div>
      <input aria-label="Algorithm step" type="range" min={0} max={last} value={at} onChange={e=>jump(Number(e.target.value))}/>
      <nav aria-label="Algorithm playback">
        <button onClick={()=>jump(0)}>Reset</button>
        <button disabled={!at} onClick={()=>jump(at-1)}>Back</button>
        <button className="lab-action" disabled={!last} onClick={()=>{if(at===last)seek(0);play(!playing);}}>{playing?'Pause':at===last?'Replay':'Play'}</button>
        <button disabled={at===last} onClick={()=>jump(at+1)}>Next</button>
        <select aria-label="Playback speed" value={delay} onChange={e=>speed(Number(e.target.value))}>
          <option value={1500}>Slow</option><option value={850}>Normal</option><option value={350}>Fast</option>
        </select>
      </nav>
    </>:<p role="alert">{factorial?'Enter one integer from 0 to 12.':'Enter up to 15 one- or two-digit integers separated by commas or spaces.'}</p>}
    <p>{lessons[mode]}</p>
  </div>;
}

export function Algorithms(){
  const [mode,select]=useState<Lesson>('Insertion sort');
  return <>
    <nav aria-label="Choose an algorithm">{(Object.keys(lessons) as Lesson[]).map(name=>
      <button key={name} aria-pressed={mode===name} onClick={()=>select(name)}>{name}</button>)}</nav>
    <Demonstration key={mode} mode={mode}/>
  </>;
}
