import {ProblemSource,type RunSources} from './ProblemSource';
import {useState} from 'react';
import type {Finding} from '../../services/diagnostics';
import './problems.css';

export function Problems({items,jump,files}:{items:Finding[];files?:RunSources;jump?:(id:string)=>void}){
  const [preview,setPreview]=useState<Finding>();
  const [query,search]=useState('');
  const [index,go]=useState(0);
  const rows=items.filter(f=>[f.file,f.message,f.advice,f.severity].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
  const current=Math.min(index,Math.max(0,rows.length-1));
  const issue=rows[current];
  if(!items.length)return null;
  return <section className="run-problems" aria-label="Problems">
    <strong>Problems · {items.length}</strong>
    {items.length>1&&<>
      <input aria-label="Search problems" placeholder="Search errors and warnings" value={query}
        onChange={e=>{search(e.target.value);go(0);}}/>
      <div><button className="btn" disabled={!current} onClick={()=>go(current-1)}>Previous</button>
        <small>{rows.length?current+1:0} / {rows.length}</small>
        <button className="btn" disabled={current+1>=rows.length} onClick={()=>go(current+1)}>Next</button></div>
    </>}
    {issue?<article aria-live="polite">
      <small>{issue.origin} · {issue.severity} · {issue.file??'File unknown'}{issue.line?' · line '+issue.line:''}{issue.column?', column '+issue.column:''}</small>
      <p>{issue.advice}</p>
      <details><summary>Original message</summary><pre>{issue.message}</pre></details>
      {issue.file&&files?.has(issue.file)&&!!issue.line&&issue.line>0&&Number.isSafeInteger(issue.line)&&
        <button className="btn" onClick={()=>setPreview(issue)}>Show source</button>}
      {issue.blockId&&jump&&<button className="btn" onClick={()=>jump(issue.blockId!)}>Show block</button>}
    </article>:<p>No matching problems.</p>}
    {preview&&files&&items.includes(preview)&&<ProblemSource files={files} issues={items} initial={preview} close={()=>setPreview(undefined)}/>}
  </section>;
}
