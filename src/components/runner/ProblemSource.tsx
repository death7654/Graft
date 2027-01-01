import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {Finding} from '../../services/diagnostics';

export type RunSources=ReadonlyMap<string,string>;

// Keep only offsets, and render a small window even for large generated files.
export function lineOffsets(text:string){
  const offsets=[0];
  for(let i=0;i<text.length;i++){
    const c=text.charCodeAt(i);
    if(c===13&&text.charCodeAt(i+1)===10)i++;
    if(c===10||c===13)offsets.push(i+1);
  }
  return offsets;
}

export function ProblemSource({files,issues,initial,close}:{
  files:RunSources;issues:Finding[];initial:Finding;close:()=>void;
}){
  const ref=useRef<HTMLDialogElement>(null);
  const valid=issues.filter(f=>f.file&&files.has(f.file)&&f.line&&Number.isSafeInteger(f.line)&&f.line>0);
  const [index,go]=useState(()=>Math.max(0,valid.indexOf(initial)));
  const issue=valid[index];
  const text=files.get(issue.file!)!;
  const offsets=useMemo(()=>lineOffsets(text),[text]);
  const line=issue.line!;
  const [center,setCenter]=useState(line);
  const first=Math.max(1,center-20),last=Math.min(offsets.length,center+20);
  const target=useRef<HTMLDivElement>(null);
  function navigate(i:number){
    go(i);setCenter(valid[i].line!);
  }
  useEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useLayoutEffect(()=>{
    target.current?.scrollIntoView({block:'center',inline:'nearest'});
  },[center,index]);
  return <dialog className="problem-source" ref={ref} onCancel={close} aria-label="Run source"
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close();}}}>
    <header><strong>{issue.file} · {line}{issue.column?' : '+issue.column:''}</strong>
      <button className="btn" onClick={close}>Close</button></header>
    <small>Read-only copy from this run. Current editor changes are separate.</small>
    <p role="status">{issue.message}</p>
    <nav aria-label="Located problems">
      <button className="btn" disabled={!index} onClick={()=>navigate(index-1)}>Previous issue</button>
      <small>{index+1} / {valid.length}</small>
      <button className="btn" disabled={index===valid.length-1} onClick={()=>navigate(index+1)}>Next issue</button>
    </nav>
    {line>offsets.length?<p>The reported line is outside this file.</p>:<>
      <div className="problem-lines" tabIndex={0} aria-label="Source lines">
        {Array.from({length:last-first+1},(_,i)=>{
          const n=first+i;
          const start=offsets[n-1],end=offsets[n]??text.length;
          const long=end-start>4096;
          const col=n===line&&issue.column?issue.column:1;
          const left=long?Math.min(Math.max(start,start+col-160),end-4096):start;
          const right=Math.min(end,left+4096);
          return <div key={n} ref={n===center?target:null} aria-current={n===line?'location':undefined}>
            <span>{n}</span><code>{left>start?'…':''}{text.slice(left,right).replace(/[\r\n]+$/,'')}{right<end?'…':''}</code>
          </div>;
        })}
      </div>
      <footer>
        <button className="btn" disabled={first===1} onClick={()=>setCenter(Math.max(1,center-40))}>Earlier lines</button>
        <button className="btn" onClick={()=>setCenter(line)}>Line {line}</button>
        <button className="btn" disabled={last===offsets.length} onClick={()=>setCenter(Math.min(offsets.length,center+40))}>Later lines</button>
      </footer>
    </>}
  </dialog>;
}
