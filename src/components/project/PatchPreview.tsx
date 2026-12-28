import { useEffect, useRef, useState } from 'react';
import {saveText} from '../../services/tauriBridge';
import type {compareBlocks} from '../../analysis/changes';
import type {patchSource} from '../../languages/patch';

export function PatchPreview({plan,close}:{plan:ReturnType<typeof patchSource>&{path:string;changes:ReturnType<typeof compareBlocks>};close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [limit,setLimit]=useState(50);
  const [error,setError]=useState('');
  useEffect(()=>{dialog.current?.showModal();},[]);
  return <dialog className="graft-dialog" ref={dialog} onCancel={close} aria-label="Source edit preview">
    <button className="btn" style={{float:'right'}} onClick={close}>Close</button>
    <h2>Review source edits</h2>
    <p>{plan.path} &middot; {plan.patches.length} changed tokens</p>
    <p>The copy parses back to the edited blocks. Unchanged source text stays intact.</p>
    <details><summary>Compare block explanations</summary>
      <div className="patch-lines">
        {plan.changes.slice(0,limit).map((row,i)=><div key={i} style={{paddingLeft:Math.min(8,row.depth)*10}}>
          {row.side==='added'?<ins>+ {row.text}</ins>:<del>- {row.text}</del>}
        </div>)}
        {plan.changes.length>limit && <button className="btn" onClick={()=>setLimit(limit+50)}>Show more</button>}
      </div>
    </details>
    <div className="patch-lines">
      {plan.patches.slice(0,limit).map(p=><div key={p.start}>
        <small>{p.line}:{p.column}</small> <del>{p.original}</del> <ins>{p.replacement}</ins>
      </div>)}
      {plan.patches.length>limit&&<button className="btn" onClick={()=>setLimit(limit+50)}>Show more</button>}
    </div>
    <button className="primary" onClick={async()=>{
      try {await saveText('edited-'+plan.path.split('/').pop(),plan.text);close();}
      catch(e){setError(String(e));}
    }}>Export copy</button>
    {error&&<p role="alert">{error}</p>}
  </dialog>;
}
