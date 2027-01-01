import {useEffect} from 'react';
import {translationIssues} from '../../languages/translation';
import {saveText} from '../../services/tauriBridge';
import {lessonReplay,objective,placement,recommend} from './learningPath';
import {useMemo,useState} from 'react';
import type {LanguageConfigJSON,Stmt,ExecutionStep} from '../../types';
import {generate} from '../../languages/generator';
import {evaluateLesson,grade,lessons,repairLoop,repairParity,checkRepair,type Lesson} from './curriculum';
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
  const [linked,link]=useState<string>();
  const [hint,hintLevel]=useState(0);
  const [guess,type]=useState('');
  const [message,report]=useState('');
  const [revealed,reveal]=useState(false);
  const [comparison,compare]=useState('');
  const parity=lesson.id==='parity';
  const broken=parity?'!=':'<=';
  const [op,setOp]=useState(broken);
  const result=useMemo(()=>evaluateLesson(
    lesson.repair?{...lesson,build:value=>parity?repairParity(op,value):repairLoop(op,value)}:lesson,lang,n
  ),[lesson,lang,n,op,parity]);
  const target=packs.find(p=>p.id===comparison);
  const alternate=useMemo(()=>{
    if(!target||!result.program)return;
    try{
      const generated=generate(result.program,target,{hasMain:true});
      const source=generated.lines.map(l=>l.text).join('\n');
      const other=evaluateLesson({...lesson,build:undefined,source},target,n);
      const issues=translationIssues(result.program,lang,target).map(i=>i.message);
      return {rows:[generate(result.program,lang,{hasMain:true}).lines,generated.lines],
        output:other.output,warning:[...generated.warnings,...issues,other.error].filter(Boolean).join(' ')};
    }catch{return {warning:'This example cannot be rendered in '+target.name+'.'};}
  },[target,result,lesson,n,lang]);
  if(!result.program)return <p role="alert">{result.error}</p>;
  const {source,program,output,steps,warnings}=result;
  return <>
    {parity&&<p>Fix the condition so even inputs print 1 and odd inputs print 0. Include zero.</p>}
    {lesson.repair&&!parity&&<p>Repair the loop so the final count equals the input. Change the comparison and check four cases, including zero.</p>}
    <pre tabIndex={0} aria-label={lang.name+' example'}>{source}</pre>
    {warnings.length>0&&<p>{warnings.join(' ')}</p>}
    {lesson.build&&<details><summary>Compare languages</summary>
      <select aria-label="Compare with" value={comparison} onChange={e=>compare(e.target.value)}>
        <option value="">Choose a language</option>
        {packs.filter(p=>p.id!==lang.id).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {alternate&&target&&<>
        <small>Choose a statement to highlight its counterpart. Simulator results can differ from native execution.</small>
        {alternate.rows?.map((lines,i)=><section key={i}>
          <strong>{i?target.name:lang.name}</strong>
          {lines.map((row,j)=><button className="study-line" key={j} disabled={!row.blockId}
            aria-pressed={!!linked&&row.blockId===linked} onClick={()=>link(row.blockId)}>{row.text||' '}</button>)}
          {revealed&&<pre>{(i?alternate.output:output)?.join('\n')??'No verified output'}</pre>}
        </section>)}
        {revealed&&alternate.output&&<p>{JSON.stringify(output)===JSON.stringify(alternate.output)?'Outputs match for this input.':'The outputs differ. Follow the linked statements to investigate.'}</p>}
        {alternate.warning&&<small>{alternate.warning}</small>}
      </>}
    </details>}
    {!revealed&&<form onSubmit={e=>{
      e.preventDefault();
      const error=lesson.repair?checkRepair(op,lang,parity):grade(output,guess);
      report(error?error+' Request a hint if you need one.':'Correct! Follow the values below.');
      if(!error){pass();reveal(true);}
    }}>
      {lesson.repair?<label>Comparison <select value={op} onChange={e=>{setOp(e.target.value);report('');}}>
        {(parity?['!=','==','<','>']:['<=','<','>','==']).map(v=><option key={v}>{v}</option>)}
      </select></label>:<label>Predict the simulator output<textarea rows={Math.min(5,Math.max(2,output.length))}
        placeholder="One value per line" value={guess} onChange={e=>{type(e.target.value);report('');}}/></label>}
      <div className="study-row">
        <button className="primary" disabled={!lesson.repair&&!guess.trim()}>{lesson.repair?'Check repair':'Check prediction'}</button>
        <button className="btn" type="button" onClick={()=>{
          const tips=[lesson.hint,lesson.repair?'Try the boundary where both sides are equal.':output.length+' output line(s). Track only the print instructions.',lesson.explanation];
          report(tips[hint]);hintLevel(Math.min(2,hint+1));
        }}>Hint {hint+1}/3</button>
      </div>
      <button className="btn" type="button" onClick={()=>{if(lesson.repair)setOp(parity?'==':'<');reveal(true);report('Review the solution, then try again for credit.');}}>Show solution</button>
    </form>}
    <p role="status">{message}</p>
    {revealed&&<>
      <pre>{output.join('\n')}</pre>
      <p>{lesson.explanation}</p>
      <Replay steps={steps}/>
      <button className="btn" onClick={async()=>{
        try{
          const path=await saveText('graft-lesson.html',lessonReplay(lang.id,lesson.id,n));
          report(path?'Saved '+path:'Replay export requested.');
        }catch(e){report(String(e));}
      }}>Export offline lesson replay</button>
      <button className="btn" onClick={()=>{reveal(false);setOp(broken);type('');report('');hintLevel(0);link(undefined);}}>Try again</button>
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
  const read=(suffix:string)=>{try{return localStorage.getItem(key+suffix);}catch{return null;}};
  const [placed,place]=useState(()=>placement.filter(q=>read(':placed')?.split(',').includes(q.id)).map(q=>q.id));
  const [answers,answer]=useState<Record<string,string>>({});
  const [placementNote,note]=useState('');
  const [awards,toggle]=useState(()=>read(':awards')==='yes');
  const next=recommend(path,passed,placed);
  const [current,choose]=useState(()=>{
    const previous=path.findIndex(l=>l.id===read(':resume'));
    return previous<0?Math.max(0,next):previous;
  });
  const [n,setN]=useState(4);
  const lesson=path[current];
  const [temporary,setTemporary]=useState(false);
  const store=(suffix:string,value:string)=>{try{localStorage.setItem(key+suffix,value);}catch{setTemporary(true);}};
  useEffect(()=>{store(':resume',lesson.id);},[key,lesson.id]);
  const goal=objective(lesson);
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
    <details><summary>My learning dashboard</summary>
      <p>Resume · {lesson.title}</p>
      <label><input type="checkbox" checked={awards} onChange={e=>{toggle(e.target.checked);store(':awards',e.target.checked?'yes':'no');}}/> Show achievements</label>
      {awards&&<p>{[passed.length>0&&'First prediction',passed.includes('repair')&&'Bug finder',passed.includes('recursion')&&'Recursion explorer',passed.length===path.length&&'Path complete'].filter(Boolean).join(' · ')||'Solve a lesson to earn your first badge.'}</p>}
      <details><summary>Optional placement · three questions</summary>
        {placement.map(q=><label key={q.id}>{q.question}<input inputMode="numeric" value={answers[q.id]??''} onChange={e=>answer({...answers,[q.id]:e.target.value})}/></label>)}
        <button className="btn" onClick={()=>{
          const skills=placement.filter(q=>answers[q.id]?.trim()===q.answer).map(q=>q.id);
          place(skills);store(':placed',skills.join(','));
          note(skills.length+' of 3 correct. Placement affects recommendations only.');
        }}>Update recommendation</button><p role="status">{placementNote}</p>
      </details>
    </details>
    {next>=0?<button className="btn" onClick={()=>choose(next)}>Recommended · {path[next].title}</button>:<strong>Path complete. Revisit any lesson.</strong>}
    <select aria-label="Choose lesson"  value={current} onChange={e=>choose(+e.target.value)}>
      {path.map((l,i)=><option key={l.id} value={i}>{passed.includes(l.id)?'✓ ':''}{i+1}. {l.title}</option>)}
    </select>
    <div className="study-row">
      <small>{lesson.level}</small>
      {lesson.build&&<label>Input <select value={n} onChange={e=>setN(+e.target.value)}>
        {[1,2,3,4,5,6].map(value=><option key={value}>{value}</option>)}
      </select></label>}
    </div>
    <p>{goal.goal}</p>
    {goal.needs.length>0&&<small>Helpful first · {goal.needs.map(id=>path.find(l=>l.id===id)?.title).join(', ')}</small>}
    <Exercise key={lesson.id+'-'+n} {...props} lesson={lesson} n={n} pass={pass}/>
    <div className="study-row">
      <button className="btn" disabled={!current} onClick={()=>choose(current-1)}>Previous</button>
      <button className="btn" disabled={current===path.length-1} onClick={()=>choose(current+1)}>Next lesson →</button>
    </div>
  </section>;
}
