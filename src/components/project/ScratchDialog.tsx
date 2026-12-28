import { useEffect, useMemo, useRef, useState } from 'react';
import { scratchProject, scratchZip } from '../../services/scratch';
import { openScratch,scratchProgram } from '../../services/readScratch';
import type { Stmt } from '../../types';

export function ScratchDialog({program,name,close,add}: {program:Stmt[];name:string;close:()=>void;add:(p:Stmt[])=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error,setError] = useState('');
  const [archive,setArchive]=useState<Awaited<ReturnType<typeof openScratch>>>();
  const [selected,select]=useState(0);
  const download=(blob:Blob,suffix='')=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob); a.download=name+suffix+'.sb3'; a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  const [busy,setBusy] = useState(false);
  const plan = useMemo(() => {
    try { return scratchProject(program); } catch (e) { return {error:String(e)}; }
  },[program]);
  useEffect(() => { dialog.current?.showModal(); },[]);
  const load = async (file:File) => {
    setBusy(true); setError('');
    try {
      setArchive(undefined); select(0);
      setArchive(await openScratch(file));
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  };
  return <dialog className="graft-dialog" ref={dialog} onCancel={close} aria-label="Scratch projects">
    <button className="btn" style={{float:'right'}} onClick={close}>Close</button>
    <h2>Scratch projects</h2>
    <h3>Export {name}</h3>
    <p>Uses the open blocks only. The green flag starts the script and clears the Output list. Initialise variables before reading them.</p>
    {'project' in plan ? <>
      {plan.warnings.map(w => <p key={w}>{w}</p>)}
      <button className="primary" onClick={() => {
        try {
          download(scratchZip(plan.project));
        } catch (e) { setError(String(e)); }
      }}>Download .sb3</button></> : <p role="alert">{plan.error}</p>}
    <hr/>
    <h3>Open a Scratch project</h3>
    <p>Choose an archive to inspect its events or add a script to a copy.</p>
    <input aria-label="Scratch archive" type="file" accept=".sb3" disabled={busy} onChange={e=>{
      const file = e.target.files?.[0]; e.target.value=''; if (file) void load(file);
    }}/>
    {archive && <section className="form">
      <p>{archive.project.targets.length-1} sprites &middot; {archive.scripts.length} event scripts</p>
      {archive.scripts.length>0 && <>
        <label>Event<select value={selected} onChange={e=>select(Number(e.target.value))}>
          {archive.scripts.map((s,i)=><option value={i} key={i}>{i+1}. {s.label}</option>)}
        </select></label>
        <p>Extract only this script body. Event triggers and saved values stay in Scratch. Speech becomes printed output.</p>
        <button className="btn" onClick={()=>{
          try {
            const prog=scratchProgram(archive.project,selected);
            if(!prog.length) throw Error('The selected script is empty.');
            add(prog);close();
          } catch(e){setError(String(e));}
        }}>Extract to new file</button>
      </>}
      {'project' in plan && <>
        <p>Add the open blocks as a separate green-flag script on the stage. Existing scripts may run at the same time. New variables and output use separate names.</p>
        <button className="primary" disabled={busy} onClick={async()=>{
          setBusy(true);setError('');
          try {
            const blob=await archive.append(plan.project);
            if(dialog.current?.open) download(blob,'-merged');
          } catch(e){setError(String(e));} finally {setBusy(false);}
        }}>Download merged copy</button>
      </>}
    </section>}
    {error && <p role="alert">{error}</p>}
  </dialog>;
}
