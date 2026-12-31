import {useMemo,useState} from 'react';
import type {CustomBlockDef,LanguageConfigJSON,Stmt} from '../../types';
import {runProgram} from '../../engine/interpreter';
import {parseCode} from '../../languages/parser';
import {simLookup} from '../../languages/customInfo';

type Props={lang:LanguageConfigJSON;practice:(program:Stmt[])=>void};

function simulate(source:string,lang:LanguageConfigJSON){
  try{
    const {prog,error}=parseCode(source,lang);
    if(!prog) return {error:error?.msg||'Could not parse the example.'};
    const trace=runProgram(prog,400,simLookup,[],false,undefined,undefined,lang.collections,undefined,lang.id);
    const output=trace[trace.length-1]?.output;
    if(trace.length>=400||trace.some(s=>/Skipped |not simulated/.test(s.label))||!output?.length)
      return {error:'This example needs a complete simulation with printed output.'};
    return {prog,trace,output};
  }catch(e){return {error:String(e)};}
}

function Challenge({lesson,lang,practice}:Props & {lesson:NonNullable<CustomBlockDef['lesson']>}){
  const [guess,type]=useState('');
  const [feedback,report]=useState('');
  const [visible,reveal]=useState(false);
  const result=useMemo(()=>simulate(lesson.source,lang),[lesson,lang]);
  const {output,prog,trace}=result;
  return <>
    <h3>{lesson.title}</h3>
    <pre>{lesson.source}</pre>
    {output&&prog&&trace?<>
      <label>Predict the simulator output, one line at a time
        <textarea rows={3} value={guess} spellCheck={false} onChange={e=>{type(e.target.value);report('');reveal(false);}}/>
      </label>
      <nav>
        <button className="lab-action" onClick={()=>{
          const lines=guess.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
          const mismatch=output.findIndex((line,i)=>line!==lines[i]);
          if(mismatch!==-1) report('Check line '+(mismatch+1)+'. '+lesson.hint);
          else if(lines.length>output.length) report('Your output has extra lines. Check where printing stops.');
          else {report('Correct!');reveal(true);}
        }}>Check answer</button>
        <button onClick={()=>report(lesson.hint)}>Hint</button>
        <button onClick={()=>{report('');reveal(true);}}>Show solution</button>
      </nav>
      <p role="status">{feedback}</p>
      {visible&&<><pre>{output.join('\n')}</pre><p>{lesson.explanation}</p>
        <details><summary>Trace {trace.length} steps</summary>
          <ol>{trace.map((s,i)=><li key={i}>{s.label}</li>)}</ol>
        </details></>}
      <button className="lab-action" onClick={()=>practice(prog)}>Add practice file to project</button>
    </>:<p role="alert">{result.error}</p>}
  </>;
}

export function BlockGuide({lang,practice}:Props){
  const [query,search]=useState('');
  const [selected,choose]=useState('');
  const blocks=useMemo(()=>(lang.customBlocks??[]).filter(b=>!b.dynamic)
    .sort((a,b)=>Number(!!b.lesson)-Number(!!a.lesson)),[lang]);
  const matches=blocks.filter(b=>[b.message,b.id,b.tooltip,b.code.open,b.lesson?.title].join(' ')
    .toLowerCase().includes(query.trim().toLowerCase()));
  const block=matches.find(b=>b.id===selected)??matches[0];
  return <div className="lab-grid guide">
    <aside>
      <input aria-label="Search language blocks" placeholder="Search blocks" value={query} onChange={e=>search(e.target.value)}/>
      {matches.map(b=><button key={b.id} aria-pressed={b===block} onClick={()=>choose(b.id)}>
        {b.lesson&&<small>Practice · </small>}{b.id.replace(/_/g,' ')}</button>)}
    </aside>
    {block?<section>
      <small>{lang.name} / {block.shape} / {block.nativeOnly?'Native only':block.sim&&block.sim!=='none'?'Simulator mapping':'No explicit simulation'}</small>
      <h2>{block.message.split(/(\{\w+\})/).map((part,i)=>/^\{\w+\}$/.test(part)?
        <code key={i}>{part.slice(1,-1)}</code>:part)}</h2>
      <p>{block.tooltip}</p>
      <details><summary>Code template and inputs</summary>
        <pre>{[block.code.open,block.shape==='container'?'    …':null,block.code.close].filter(Boolean).join('\n')}</pre>
        {block.args?.map(a=><p key={a.name}><strong>{a.name}</strong> · {a.kind==='input'?'Connect a value or expression':a.kind==='body'?'Nest statements here':a.kind}
          {a.options?.length?' · '+a.options.join(', '):''}</p>)}
      </details>
      {block.lesson&&<Challenge key={lang.id+'.'+block.id} lang={lang} lesson={block.lesson} practice={practice}/>}
    </section>:<p>{blocks.length?'No matching blocks.':'This pack has no custom blocks yet.'}</p>}
  </div>;
}
