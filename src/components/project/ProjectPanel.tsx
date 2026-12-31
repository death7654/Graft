import {GitPanel} from './GitPanel';
import { useEffect, useRef, useState } from 'react';
import { workspace,type OpenedProject } from '../../services/tauriBridge';

interface Props { root: string; onRoot: (r: string) => void; name: string; onName: (n: string) => void; onSave: () => Promise<void>; error?:string; onOpen: (opened:OpenedProject,name:string) => void; dirty: boolean; onNew: () => void }

export function ProjectPanel({ error,root, onRoot, name, onName, onSave, onOpen, dirty, onNew }: Props) {
  const sequence=useRef(0);
  useEffect(()=>()=>{sequence.current++;},[root,name,dirty]);
  const [items, setItems] = useState<string[]>([]);
  const [opening,setOpening]=useState('');
  const [armed, setArmed] = useState('');
  const [msg, setMsg] = useState('');
  const refresh = () => workspace.list(root).then(setItems).catch((e) => setMsg(String(e)));
  useEffect(()=>{setOpening('');setArmed('');void refresh();},[root]);
  const attempt = async (f: () => Promise<void>) => { setMsg(''); try { await f(); } catch (e) { setMsg(String(e)); } await refresh(); };
  return (
    <div className="list form">
      <label>Working folder (full path, blank for Documents/Graft)<input value={root} onChange={(e) => onRoot(e.target.value)} /></label>
      <button className="btn" onClick={() => void attempt(async () => { const dir = await workspace.pick(); if (dir) onRoot(dir); })}>Choose folder…</button>
      <p className="hint">{error?'Check project files':dirty?'Unsaved changes':'All changes saved'}</p>
      {error&&<p role="alert" className="hint">{error}</p>}
      <button className="btn" onClick={onNew}>New project</button>
      <label>Project name<input value={name} onChange={(e) => onName(e.target.value)} /></label>
      <button className="primary" onClick={() => void attempt(onSave)}>Save project (Ctrl+S)</button>
      <GitPanel dirty={dirty}/>
      {items.map((p) => (
        <div key={p} className="project-row">
          <button className="item" onClick={()=>{
            if(dirty&&opening!==p){setOpening(p);setArmed('');return;}
            setOpening('');
            const request=++sequence.current;
            void attempt(async()=>{
              const opened=await workspace.load(root,p);
              if(request===sequence.current)onOpen(opened,p);
            });
          }}>{dirty&&opening===p?'Discard unsaved edits and open '+p:p}</button>
          <button className="btn" onClick={() => {
            sequence.current++;setOpening('');
            if (armed !== p) { setArmed(p); return; }
            setArmed('');
            void attempt(async () => { if (!(await workspace.remove(root, p))) setMsg('Removed Graft’s files. Other files in the folder were kept.'); });
          }}>{armed === p ? `Click again to delete ${p}` : 'Remove'}</button>
        </div>
      ))}
      {msg && <p className="hint">{msg}</p>}
    </div>
  );
}
