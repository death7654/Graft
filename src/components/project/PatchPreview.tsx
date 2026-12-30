import { useEffect, useRef, useState } from 'react';
import {saveText} from '../../services/tauriBridge';
import type {SourceReview} from '../../languages/patch';

function describeChange(change:SourceReview['patches'][number]){
  if(change.fromLine!==undefined)return 'Move from line '+change.fromLine;
  if(change.movedTo==='end')return 'Move to end of file';
  if(change.movedTo!==undefined)return 'Move before original line '+change.movedTo;
  if(change.movedFrom)return 'Insert from '+(change.movedFrom.length===1?'line ':'lines ')+change.movedFrom.join(', ');
  return !change.original?'Insert':!change.replacement?'Delete':'Replace';
}

export function PatchPreview({plan,close,archive,stale=false}:{plan:SourceReview;close:()=>void;archive?:()=>Blob;stale?:boolean}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [limit,setLimit]=useState(50);
  const [error,setError]=useState('');
  useEffect(()=>{dialog.current?.showModal();},[]);
  return <dialog className="graft-dialog" ref={dialog} onCancel={close} aria-label="Source edit preview">
    <button className="btn" style={{float:'right'}} onClick={close}>Close</button>
    <h2>Review source edits</h2>
    {stale&&<p role="alert">The workspace changed after this preview opened. Close it and review the current edits before exporting.</p>}
    {!plan.generated&&plan.patches.some(p=>p.fromLine!==undefined||p.movedFrom)&&
      <p>Moved statements carry their inline comments. Line numbers refer to the original file.</p>}
    {plan.generated?<section>
      <p>{plan.path} &middot; Generated copy</p>
      <p>{plan.generated.reason} Review the generated code before exporting. Comments and formatting may change. The original stays untouched.</p>
      <details><summary>Original source</summary><pre className="patch-lines">{plan.generated.original}</pre></details>
      <details open><summary>{plan.generated.filename}</summary><pre className="patch-lines">{plan.text||'(empty file)'}</pre></details>
    </section>:<>
      <p>{plan.path} &middot; {plan.patches.length} source {plan.patches.length===1?'edit':'edits'}</p>
      <p>The copy parses back to the edited blocks. Unchanged source text stays intact.</p>
    </>}
    <details><summary>Compare block explanations</summary>
      <div className="patch-lines">
        {plan.changes.slice(0,limit).map((row,i)=><div key={i} style={{paddingLeft:Math.min(8,row.depth)*10}}>
          {row.side==='added'?<ins>+ {row.text}</ins>:<del>- {row.text}</del>}
        </div>)}
        {plan.changes.length>limit && <button className="btn" onClick={()=>setLimit(limit+50)}>Show more</button>}
      </div>
    </details>
    <div className="patch-lines">
      {plan.patches.slice(0,limit).map((p,index)=><div key={p.start+'-'+index}>
        <small>{p.line}:{p.column} &middot; {describeChange(p)}</small>{' '}
        {p.fromLine!==undefined||p.movedFrom
          ? <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{p.replacement}</pre>
          : <>{p.original&&<del>{p.original}</del>} {p.replacement&&<ins>{p.replacement}</ins>}</>}
      </div>)}
      {plan.patches.length>limit&&<button className="btn" onClick={()=>setLimit(limit+50)}>Show more</button>}
    </div>
    <button className="primary" disabled={stale} onClick={async()=>{
      try {await saveText(plan.generated?.filename??'edited-'+plan.path.split('/').pop(),plan.text,plan.encoding);close();}
      catch(e){setError(String(e));}
    }}>{plan.generated?'Export generated copy':'Export copy'}</button>
    {!plan.generated&&archive&&<>
      <p className="hint">The source ZIP includes this reviewed file, other imported originals and current text attachments. Other block edits are excluded.</p>
      <button className="btn" disabled={stale} onClick={()=>{
        try{
          const link=document.createElement('a');
          link.href=URL.createObjectURL(archive());
          link.download='reviewed-sources.zip';
          try{link.click();}finally{window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);}
          close();
        }catch(e){setError(String(e));}
      }}>Export reviewed sources (ZIP)</button>
    </>}
    {error&&<p role="alert">{error}</p>}
  </dialog>;
}
