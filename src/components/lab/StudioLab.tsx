import {Algorithms} from './Algorithms';
import {translationIssues} from '../../languages/translation';
import {analyzeBlocks} from '../../analysis/semantics';
import {useEffect,useMemo,useRef,useState} from 'react';
import type { ExecutionStep, LanguageConfigJSON, Stmt } from '../../types';
import type {SourceFile,resolveModules} from '../../languages/project';
import {exprsOf,subBlocks,walkStmts} from '../../types/ast';
import {explain,exprText} from '../../analysis/explain';
import {generate} from '../../languages/generator';
import {compareFrames} from '../../analysis/experiment';
import './lab.css';
import {BlockGuide} from './BlockGuide';

export const modes=['Architecture','Compare languages','Replay','Algorithms','Experiments','Check blocks','Predict output','Block guide'] as const;
export type Mode=typeof modes[number];
import {Experiments} from './Experiments';
import type {Baseline} from '../../analysis/performance';
type Props={
  baseline?:Baseline; pin?:(b?:Baseline)=>void;
  practice:(program:Stmt[])=>void; mode:Mode; files:SourceFile[]; active:number; graph:ReturnType<typeof resolveModules>;
  program:Stmt[]; langs:LanguageConfigJSON[]; lang:LanguageConfigJSON; steps:ExecutionStep[];
  index:number; input:string; close:()=>void; jump:(file:number,block?:string)=>void; seek:(i:number)=>void;
};

function Checks({files,active,jump}:Props){
  const [selected,choose]=useState(active);
  const [limit,more]=useState(60);
  const {issues,bindings}=analyzeBlocks(files[selected].program);
  return <>
    <h3>Portable block checks</h3>
    <select aria-label="File to check" value={selected} onChange={e=>{choose(+e.target.value);more(60);}}>
      {files.map((f,i)=><option key={i} value={i}>{f.name}</option>)}
    </select>
    <p>{issues.length} possible issues. Select a result to inspect the block. Inference covers common operations and treats language-specific behavior as unknown.</p>
    {issues.slice(0,limit).map((issue,i)=><button key={i} className="lab-block" onClick={()=>jump(selected,issue.block)}>
      <small>{issue.scope||'Main'}</small>{issue.message}</button>)}
    <h3>Inferred assignments</h3>
    {bindings.slice(0,limit).map(b=><button className="lab-block" key={b.block} onClick={()=>jump(selected,b.block)}>
      <small>{b.scope||'Main'}</small>{b.name} <strong>{b.type}</strong></button>)}
    {Math.max(issues.length,bindings.length)>limit&&<button onClick={()=>more(limit+60)}>Show more</button>}
  </>;
}

function Predict({steps,seek,close,program}:Props){
  const expressions=useMemo(()=>{
    const map=new Map<string,string>();
    walkStmts(program,s=>{if(s.kind==='print')map.set(s.id,exprText(s.value));});
    return map;
  },[program]);
  const questions=useMemo(()=>steps.flatMap((s,i)=>s.output.length>(steps[i-1]?.output.length??0)?[i]:[]),[steps]);
  const [n,select]=useState(0);
  const [guess,type]=useState('');
  const [checked,check]=useState(false);
  const at=questions[n];
  if(at===undefined)return <p>Add a print block and run the simulator to create a prediction exercise.</p>;
  const before=steps[at-1],answer=steps[at].output.slice(-1)[0];
  return <>
    <small>Print {n+1} of {questions.length}</small>
    <h3>What will the program print next?</h3>
    <pre>print({expressions.get(steps[at].blockId)??'custom output'})</pre>
    <p>Memory just before step {at+1}</p>
    <pre>{before?.memory.variables.map(v=>v.name+' = '+v.value).join('\n')||'No variables yet'}</pre>
    <form onSubmit={e=>{e.preventDefault();check(true);}}>
      <input aria-label="Predicted output" value={guess} onChange={e=>{type(e.target.value);check(false);}}/>
      <button className="lab-action">Check answer</button>
    </form>
    {checked&&<section aria-live="polite">
      <h3>{guess===answer?'Correct':'The simulator printed '+JSON.stringify(answer)}</h3>
      <p>{steps[at].label}</p>
      <button onClick={()=>{seek(at);close();}}>Inspect this step</button>
      <button disabled={n+1===questions.length} onClick={()=>{select(n+1);type('');check(false);}}>Next prediction</button>
    </section>}
  </>;
}

function Architecture({files,graph,active,jump}:Props) {
  const [selected,choose]=useState(active);
  const [path,setPath]=useState<Stmt[]>([]);
  const [query,search]=useState('');
  const [limit,more]=useState(40);
  const order=useMemo(()=>new Map(files.map((f,i)=>[f,i])),[files]);
  const file=files[selected];
  const node=path[path.length-1];
  const reverse=useMemo(()=>{
    const incoming=new Map<SourceFile,SourceFile[]>();
    for(const [from,edges] of graph.edges)for(const to of edges.keys()){
      const list=incoming.get(to)??[];
      list.push(from);incoming.set(to,list);
    }
    return incoming;
  },[graph]);
  const related={out:Array.from(graph.edges.get(file)??[]),incoming:reverse.get(file)??[]};
  const blocks=node?subBlocks(node).flat():file.program;
  const pick=(i:number)=>{choose(i);setPath([]);more(40);};
  const label=(s:Stmt)=>s.kind==='function'?s.name+'()':s.kind==='custom'?s.block:s.kind;
  const description=(s:Stmt)=>{
    const shallow=s.kind==='custom'?{...s,bodies:{}}:s.kind==='if'?{...s,body:[],orelse:undefined}:'body' in s?{...s,body:[]}:s;
    return explain([shallow]).items[0]?.text??label(s);
  };
  const filtered=useMemo(()=>files.flatMap((f,i)=>f.name.toLowerCase().includes(query.toLowerCase())?[i]:[]),[files,query]);
  return <div className="lab-grid">
    <aside><h3>Project · {files.length}</h3>
      <input placeholder="Filter files" aria-label="Filter architecture" value={query} onChange={e=>search(e.target.value)}/>
      {filtered.slice(0,limit).map(i=><button key={i} aria-pressed={i===selected} onClick={()=>pick(i)}>{files[i].name}</button>)}
      {filtered.length>limit&&<button onClick={()=>more(limit+40)}>More files</button>}
    </aside>
    <section>
      <nav aria-label="Block path"><button onClick={()=>pick(selected)}>{file.name}</button>
        {path.map((s,i)=><button key={i} onClick={()=>setPath(path.slice(0,i+1))}> / {label(s)}</button>)}</nav>
      {!node&&<><p>Dependencies reachable from {files[active].name}. Select a file to inspect its blocks.</p>
        <div className="lab-edges">
          <div><small>Used by</small>{related.incoming.slice(0,limit).map(f=><button key={f.name} onClick={()=>pick(order.get(f)!)}>{f.name}</button>)}</div>
          <b>&rarr; {file.name} &rarr;</b>
          <div><small>Uses</small>{related.out.slice(0,limit).map(([f,names])=><button key={f.name} title={names.join(', ')} onClick={()=>pick(order.get(f)!)}>{f.name}</button>)}</div>
        </div></>}
      {node&&<><h3>{description(node)}</h3>
        {exprsOf(node).map((e,i)=><pre key={i}>{exprText(e)}</pre>)}</>}
      <button className="lab-action" onClick={()=>jump(selected,node?.id)}>Open in editor</button>
      <h3>{node?'Nested blocks':'Top-level blocks'} · {blocks.length}</h3>
      {blocks.slice(0,limit).map((s,i)=><button className="lab-block" key={i} onClick={()=>setPath([...path,s])}>
        <small>{label(s)}</small>{description(s)} <span>›</span></button>)}
      {Math.max(blocks.length,related.incoming.length,related.out.length)>limit&&<button onClick={()=>more(limit+40)}>Show more</button>}
    </section>
  </div>;
}

export function Comparison({program,langs,lang}:Pick<Props,'program'|'langs'|'lang'>) {
  const [left,setLeft]=useState(lang.id);
  const [right,setRight]=useState(langs.find(l=>l.id!==lang.id)?.id??lang.id);
  const [hover,highlight]=useState<string>();
  const results=useMemo(()=>[left,right].map(id=>{
    const pack=langs.find(l=>l.id===id)!;
    try {return generate(program,pack);}
    catch(e) {return {lines:[],warnings:[String(e)]};}
  }),[left,right,program,langs]);
  const [limit,more]=useState(300);
  const source=langs.find(l=>l.id===left)??lang;
  const target=langs.find(l=>l.id===right)??lang;
  const issues=useMemo(()=>translationIssues(program,source,target),[source,target,program]);
  const blocked=new Set(issues.filter(x=>x.severity==='blocked').flatMap(x=>x.ids));
  const unavailable=useMemo(()=>[source,target].map(pack=>new Set(
    translationIssues(program,lang,pack,true).filter(x=>x.severity==='blocked').flatMap(x=>x.ids)
  )),[source,target,program,lang]);
  const [selected,select]=useState<string>();
  const pair=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!selected)return;
    pair.current?.querySelectorAll('pre').forEach(pre=>{
      const line=pre.querySelector<HTMLElement>('[data-selected=true]');
      if(line)pre.scrollTop=line.offsetTop-pre.offsetTop-pre.clientHeight/2;
    });
  },[selected,limit]);
  return <><p>Compare the left language with the right using the same blocks. Select a finding to locate it in both previews.</p>
    <strong role="status">{blocked.size||unavailable.some(set=>set.size)?'Incomplete translation':issues.length||results.some(r=>r.warnings.length)?'Review before running':left===right?'Same language':'No known differences detected. Verify with example inputs.'}</strong>
    {issues.map(issue=><div key={issue.code}>
      <button onClick={()=>{
        const id=issue.ids[(issue.ids.indexOf(selected??'')+1)%issue.ids.length];
        select(id);
        more(Math.max(limit,...results.map(r=>r.lines.findIndex(l=>l.blockId===id)+1)));
      }}>{issue.severity==='blocked'?'Blocked':'Review'} ({issue.ids.length}) {issue.message}</button>
    </div>)}
    <div ref={pair} className="lab-pair">{results.map(({lines,warnings},i)=><section key={i}>
      <select aria-label={i?'Right language':'Left language'} value={i?right:left} onChange={e=>{select(undefined);(i?setRight:setLeft)(e.target.value);}}>
        {langs.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
      {warnings.map(w=><p key={w} role="alert">{w}</p>)}
      <pre onMouseLeave={()=>highlight(undefined)}>{lines.slice(0,limit).map((line,j)=><span key={j} data-selected={!!selected&&line.blockId===selected} data-on={!!(hover||selected)&&line.blockId===(hover||selected)} onMouseEnter={()=>highlight(line.blockId)}>{line.blockId&&(unavailable[i].has(line.blockId)||i===1&&blocked.has(line.blockId))?'[Translation unavailable]':line.text||' '}</span>)}</pre>
    </section>)}</div>
    {results.some(r=>r.lines.length>limit)&&<button onClick={()=>more(limit+300)}>Show more lines</button>}</>;
}

function Replay({steps,index,seek,close}:Props) {
  const [at,setAt]=useState(Math.max(0,Math.min(index,steps.length-1)));
  const [base,pin]=useState(0);
  const [playing,play]=useState(false);
  useEffect(()=>{
    if(!playing)return;
    if(at>=steps.length-1){play(false);return;}
    const timer=setTimeout(()=>setAt(at+1),350);
    return ()=>clearTimeout(timer);
  },[playing,at,steps]);
  if(!steps.length)return <p>No trace available. Check the simulator for errors.</p>;
  const current=steps[at];
  const changes=compareFrames(steps[base],current);
  const move=(i:number)=>{play(false);setAt(i);};
  return <>
    <h3>Step {at+1} / {steps.length} · {current.label}</h3>
    <input aria-label="Replay step" type="range" min={0} max={steps.length-1} value={at} onChange={e=>move(Number(e.target.value))}/>
    <nav>
      <button disabled={!at} onClick={()=>move(at-1)}>Previous</button>
      <button onClick={()=>{if(at===steps.length-1)setAt(0);play(!playing);}}>{playing?'Pause':'Play'}</button>
      <button disabled={at===steps.length-1} onClick={()=>move(at+1)}>Next</button>
      <button onClick={()=>pin(at)}>Pin step {at+1}</button>
      <button className="lab-action" onClick={()=>{seek(at);close();}}>Inspect in editor</button>
    </nav>
    <p>{current.stack.join(' / ')} · {current.memory.slotsUsed} memory slots</p>
    <div className="lab-pair"><section>
      <h3>Changes since step {base+1}</h3>
      {!changes.length&&<p>No changed values</p>}
      {changes.map(v=><div className="lab-block" key={v.name}><small>{v.name}</small>{v.before??'∅'} &rarr; {v.after??'∅'}</div>)}
    </section><section>
      <h3>Memory at step {at+1}</h3>
      {current.memory.variables.map(v=><div key={v.scope+v.name} className="lab-block"><small>{v.name} · {v.type}</small>{v.value}</div>)}
      {current.memory.heap.map(h=><div key={h.id}><small>{h.id}</small><pre>{JSON.stringify(h.items)}</pre></div>)}
      <h3>Output</h3><pre>{current.output.join('\n')||'No output yet'}</pre>
    </section></div>
  </>;
}

export function StudioLab(props:Props) {
  const [mode,select]=useState<Mode>(props.mode);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{dialog.current?.showModal();},[]);
  const Page={'Architecture':Architecture,'Compare languages':Comparison,'Replay':Replay,'Algorithms':Algorithms,'Experiments':Experiments,'Check blocks':Checks,'Predict output':Predict,'Block guide':BlockGuide}[mode];
  return <dialog className="graft-dialog studio-lab" ref={dialog} onCancel={props.close} aria-label="Learning lab">
    <header><strong>Graft <small>/ Learning lab</small></strong><button onClick={props.close}>Close</button></header>
    <nav>{modes.map(m=><button aria-pressed={mode===m} key={m} onClick={()=>select(m)}>{m}</button>)}</nav>
    <div className="lab-body"><Page {...props}/></div>
  </dialog>;
}
