import {useMemo,useState} from 'react';
import type {LanguageConfigJSON,Stmt,ExecutionStep} from '../../types';
import {generate} from '../../languages/generator';
import {evaluateLesson,grade,lessons,repairLoop,checkRepair,type Lesson} from './curriculum';
import {History} from './History';
import {MemoryVisualizer} from '../visualizers/MemoryVisualizer';

type Props={lang:LanguageConfigJSON;packs:LanguageConfigJSON[];practice:(program:Stmt[])=>void};

function Replay({steps}:{steps:ExecutionStep[]}){
  const [index,seek]=useState(0);
  const step=steps[index];
  return <section className="study-replay">
    <div className="study-row"><b>Replay</b><span>Step {index+1} of {steps.length}</span></div>
    <input aria-label="Lesson step" type="range" min={1} max={steps.length} value={index+1} onChange={e=>seek(+e.target.value-1)}/>
    <p role="status">{step.label}</p>
    <div className="study-row">
      <button className="btn" disabled={!index} onClick={()=>seek(index-1)}>Back</button>
      <button className="btn" disabled={index===steps.length-1} onClick={()=>seek(index+1)}>Step forward</button>
    </div>
    <ol className="study-stack" aria-label="Active frames">
      {step.stack.map((label,i)=><li key={i} style={{marginLeft:Math.min(i,8)*8}}>{label}</li>)}
    </ol>
    <History steps={steps} index={index} seek={seek}/>
    <MemoryVisualizer mem={step.memory} prev={steps[index-1]?.memory}/>
    <div className="lbl">Output so far</div><pre>{step.output.join('\n')||'No output yet'}</pre>
  </section>;
}

function Exercise({lang,packs,lesson,n,pass,practice}:Props&{lesson:Lesson;n:number;pass:()=>void}){
  const [guess,type]=useState('');
  const [message,report]=useState('');
  const [revealed,reveal]=useState(false);
  const [comparison,compare]=useState('');
  const [op,setOp]=useState('<=');
  const result=useMemo(()=>evaluateLesson(
    lesson.repair?{...lesson,build:value=>repairLoop(op,value)}:lesson,lang,n
  ),[lesson,lang,n,op]);
  const target=packs.find(p=>p.id===comparison);
  const alternate=useMemo(()=>{
    if(!target||!result.program)return;
    try{
      const generated=generate(result.program,target,{hasMain:true});
      return {text:generated.lines.map(l=>l.text).join('\n'),warning:generated.warnings.join(' ')};
    }catch{return {text:'',warning:'This example cannot be rendered in '+target.name+'.'};}
  },[target,result]);
  if(!result.program)return <p role="alert">{result.error}</p>;
  const {source,program,output,steps,warnings}=result;
  return <>
    {lesson.repair&&<p>Repair the loop so the final count equals the input. Change the comparison and check three cases.</p>}
    <pre tabIndex={0} aria-label={lang.name+' example'}>{source}</pre>
    {warnings.length>0&&<p>{warnings.join(' ')}</p>}
    {lesson.build&&<details><summary>Compare languages</summary>
      <select aria-label="Compare with" value={comparison} onChange={e=>compare(e.target.value)}>
        <option value="">Choose a language</option>
        {packs.filter(p=>p.id!==lang.id).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {alternate&&<><pre tabIndex={0}>{alternate.text}</pre><small>{alternate.warning||'Generated preview. Check runtime differences before use.'}</small></>}
    </details>}
    {!revealed&&<form onSubmit={e=>{
      e.preventDefault();
      const error=lesson.repair?checkRepair(op,lang):grade(output,guess);
      report(error?error+' '+lesson.hint:'Correct! Follow the values below.');
      if(!error){pass();reveal(true);}
    }}>
      {lesson.repair?<label>Loop comparison <select value={op} onChange={e=>{setOp(e.target.value);report('');}}>
        {['<=','<','>','=='].map(v=><option key={v}>{v}</option>)}
      </select></label>:<label>Predict the simulator output<textarea rows={Math.min(5,Math.max(2,output.length))}
        placeholder="One value per line" value={guess} onChange={e=>{type(e.target.value);report('');}}/></label>}
      <div className="study-row">
        <button className="primary" disabled={!lesson.repair&&!guess.trim()}>{lesson.repair?'Check repair':'Check prediction'}</button>
        <button className="btn" type="button" onClick={()=>report(lesson.hint)}>Hint</button>
      </div>
      <button className="btn" type="button" onClick={()=>{if(lesson.repair)setOp('<');reveal(true);report('Review the solution, then try again for credit.');}}>Show solution</button>
    </form>}
    <p role="status">{message}</p>
    {revealed&&<>
      <pre>{output.join('\n')}</pre>
      <p>{lesson.explanation}</p>
      <Replay steps={steps}/>
      <button className="btn" onClick={()=>{reveal(false);setOp('<=');type('');report('');}}>Try again</button>
    </>}
    <button className="btn" onClick={()=>practice(program)}>Add practice file</button>
  </>;
}

export function Course(props:Props){
  const {lang}=props;
  const path=useMemo(()=>lessons(lang),[lang]);
  const key='graft-course-v1:'+lang.id;
  const [passed,setPassed]=useState<string[]>(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(key)??'[]');
      if(Array.isArray(saved))return path.filter(l=>saved.includes(l.id)).map(l=>l.id);
    }catch{/* keep learning in memory */}
    return [];
  });
  const [current,choose]=useState(()=>Math.max(0,path.findIndex(l=>!passed.includes(l.id))));
  const [n,setN]=useState(4);
  const lesson=path[current];
  const [temporary,setTemporary]=useState(false);
  const pass=()=>{
    if(passed.includes(lesson.id))return;
    const next=[...passed,lesson.id];
    setPassed(next);
    try{localStorage.setItem(key,JSON.stringify(next));}catch{setTemporary(true);}
  };
  return <section className="study" aria-label={lang.name+' learning path'}>
    <div className="study-row"><strong>{lang.name} path</strong><span>{passed.length} / {path.length} solved</span></div>
    <progress aria-label="Lessons solved" value={passed.length} max={path.length}/>
    {temporary&&<small>Progress is available until this panel closes.</small>}
    <select aria-label="Choose lesson" value={current} onChange={e=>choose(+e.target.value)}>
      {path.map((l,i)=><option key={l.id} value={i}>{passed.includes(l.id)?'✓ ':''}{i+1}. {l.title}</option>)}
    </select>
    <div className="study-row">
      <small>{lesson.level}</small>
      {lesson.build&&<label>Input <select value={n} onChange={e=>setN(+e.target.value)}>
        {[1,2,3,4,5,6].map(value=><option key={value}>{value}</option>)}
      </select></label>}
    </div>
    <Exercise key={lesson.id+'-'+n} {...props} lesson={lesson} n={n} pass={pass}/>
    <div className="study-row">
      <button className="btn" disabled={!current} onClick={()=>choose(current-1)}>Previous</button>
      <button className="btn" disabled={current===path.length-1} onClick={()=>choose(current+1)}>Next lesson →</button>
    </div>
  </section>;
}
