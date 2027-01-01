import {useEffect,useRef,useState} from 'react';
import {runProgram} from '../../engine/interpreter';
import type {Stmt} from '../../types';
import './welcome.css';

export type GuidePage='tutorial'|'help';
type Action='lessons'|'guide'|'output'|'files'|'memory'|'step'|'projects';
const topics:[string,string,Action,string][]=[
  ['How do I build a program?','Pick a category in the block toolbox. Drag a block onto the canvas and snap another one below it. Read the stack from top to bottom.','guide','Browse blocks'],
  ['Where do I see the result?','Run plays your program. A print block sends a value to Output. Setting a variable alone doesn’t print anything.','output','Open output'],
  ['What is a variable?','A variable gives a value a name. Set score to 2, then change it by 1. The new value is 3. Use Next line to watch the value change.','memory','Watch variables'],
  ['How do loops and decisions work?','Repeat runs the blocks inside it several times. An if block runs its contents only when its condition is true. Try predicting the result before you run.','lessons','Explore lessons'],
  ['How do I fix a mistake?','Reset returns to the beginning. Next line advances one step. Compare the highlighted block with the value you expected. Step back to find the first difference.','step','Open step view'],
  ['How do I edit code?','Choose Code to type, or Split on desktop to see both views. Apply to blocks updates the canvas. If a line has an error, fix it or use Revert to discard the draft.','files','My files'],
  ['How do I save or reopen work?','Use File → Save project folder or export a project ZIP for a portable copy. Export code saves the generated source. Keep a backup before replacing a project.','projects','Open projects'],
  ['How do I use a dataset?','Choose File → Add dataset for CSV, TSV or ARFF. Open Datasets in My files to search a preview. Native Run uses the full file. Only run trusted programs.','files','My files'],
  ['Why does Native Run ask for a start point?','Some languages need a main function. Choose the file that contains it under Build and run from. If there is no main, choose a start point in Native Run.','projects','Build settings'],
];
const lessons=[
  ['Give a number a name','A variable remembers a value. Here we call it score. Print shows that value in the output.'],
  ['Change the score','Change adds to the value you saved. Start with 2 points and collect one more.'],
  ['Repeat an action','A loop repeats the block inside it. Pick a number of turns. Each turn adds one point. Print runs once, after the loop.']
];
function exercise(step:number,turns:number):Stmt[]{
  const add:Stmt={kind:'change',id:'gain',name:'score',value:{k:'num',v:1}};
  const body:Stmt[]=[{kind:'set',id:'start',name:'score',value:{k:'num',v:2}}];
  if(step===1)body.push(add);
  if(step===2)body.push({kind:'repeat',id:'turns',times:{k:'num',v:turns},body:[add]});
  body.push({kind:'print',id:'result',value:{k:'var',n:'score'}});
  return body;
}
const key='graft-first-steps-v1';
function progress(){
  try{return Math.max(0,Math.min(3,Number(localStorage.getItem(key))|0));}catch{return 0;}
}
function remember(n:number){try{localStorage.setItem(key,String(n));}catch{/* Session only */}}

export default function StartHere({open}:{open:(page:GuidePage)=>void}){
  const [hidden,hide]=useState(()=>{try{return localStorage.getItem('graft-start-hidden')==='1';}catch{return false;}});
  if(hidden||progress()===3)return null;
  return <section className="start-here welcome" aria-label="Getting started">
    <span className="seed" aria-hidden="true">▸</span>
    <div><strong>Build your first program</strong><small>Three short activities · No coding experience needed</small></div>
    <button className="primary" onClick={()=>open('tutorial')}>{progress()?'Resume tutorial':'Start tutorial'}</button>
    <button onClick={()=>open('help')}>Get help</button>
    <button aria-label="Hide getting started" title="Hide this tip" onClick={()=>{hide(true);try{localStorage.setItem('graft-start-hidden','1');}catch{/* Session only */}}}>×</button>
  </section>;
}

export function LearningGuide({initial,close,action,practice}:{initial:GuidePage;close:()=>void;action:(a:Action)=>void;practice:(program:Stmt[])=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [page,setPage]=useState(initial);
  const [step,go]=useState(()=>progress()%3);
  const [turns,setTurns]=useState(3);
  const [guess,predict]=useState('');
  const [answer,show]=useState('');
  const [query,search]=useState('');
  const [done,finish]=useState(false);
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{title.current?.focus();},[step,page,done]);
  const program=exercise(step,turns);
  const changeStep=(n:number)=>{show('');predict('');go(n);finish(false);};
  const hits=topics.filter(t=>t.join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const open=(a:Action)=>{close();action(a);};
  return <dialog ref={dialog} className="learning-guide" aria-labelledby="learning-title" onCancel={close}
    onKeyDown={e=>{
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();close();}
    }}>
    <header>
      <button aria-pressed={page==='tutorial'} onClick={()=>setPage('tutorial')}>Tutorial</button>
      <button aria-pressed={page==='help'} onClick={()=>setPage('help')}>Help</button>
      <button aria-label="Close guide" onClick={close}>×</button>
    </header>
    <div className="guide-body">
      <h2 tabIndex={-1} id="learning-title" ref={title}>{page==='help'?'How can we help?':done?'You built a score counter!':lessons[step][0]}</h2>
      {page==='help'?<>
        <input type="search" aria-label="Search help" placeholder="Search blocks, loops, files…" value={query} onChange={e=>search(e.target.value)}/>
        {!hits.length&&<p>No matching topics. Try “run” or “files”.</p>}
        {hits.map(([name,text,id,label])=><details key={name}><summary>{name}</summary><p>{text}</p><button onClick={()=>open(id)}>{label} →</button></details>)}
        <p className="guide-note">F1 Help · F5 Run or pause · F10 Next line · Shift + F5 Reset</p>
      </>:done?<>
        <p>You stored a number, changed it in a loop and printed the result. Try making the score go up by two in the editor.</p>
        <p className="guide-note">Add a new practice file to this project or keep exploring without changing it.</p>
        <div className="guide-actions"><button onClick={()=>changeStep(0)}>Try again</button><button onClick={()=>open('lessons')}>Lessons</button>
          <button className="primary" onClick={()=>{close();practice(program);}}>Add practice file</button></div>
      </>:<>
        <div className="guide-progress">Step {step+1} of 3 {lessons.map((_,i)=><i key={i} data-active={i<=step}/>)}</div>
        <p>{lessons[step][1]}</p>
        <div className="guide-stack">
          <div>Set <b>score</b> to <b>2</b></div>
          {step===1&&<div>Change <b>score</b> by <b>1</b></div>}
          {step===2&&<div className="guide-loop">Repeat <select aria-label="Number of turns" value={turns} onChange={e=>{setTurns(Number(e.target.value));show('');predict('');}}>{[2,3,4,5].map(n=><option key={n}>{n}</option>)}</select> times
            <div>Change <b>score</b> by <b>1</b></div></div>}
          <div>Print <b>score</b></div>
        </div>
        <form onSubmit={e=>{
          e.preventDefault();
          const trace=runProgram(program);
          show(trace[trace.length-1].output.join('').trim());
        }}>
          <label>What number will print?<input required inputMode="numeric" pattern="[0-9]+" value={guess} onChange={e=>{predict(e.target.value);show('');}}/></label>
          <button className="primary">Run example</button>
        </form>
        <div role="status">{answer&&<p><strong>Output · {answer}</strong> {Number(guess)===Number(answer)?'You got it!':'Try tracing it again.'} {step===0?'Print reads the stored 2.':'You started at 2 and added 1 '+(step===1?'once.':turns+' times.')}</p>}</div>
        <div className="guide-actions">
          {step>0&&<button onClick={()=>changeStep(step-1)}>Back</button>}
          <button disabled={!answer} onClick={()=>{
            remember(Math.max(progress(),step+1));
            if(step===2)finish(true);else changeStep(step+1);
          }}>{step===2?'Finish':'Next activity'} →</button>
        </div>
        <small className="guide-note">This example runs separately from your project.</small>
      </>}
    </div>
  </dialog>;
}
