import { useEffect, useState } from 'react';
import { workspace } from '../../services/tauriBridge';

interface Props { root: string; onRoot: (r: string) => void; name: string; onName: (n: string) => void; onSave: () => Promise<void>; onOpen: (json: string) => void; dirty: boolean; onNew: () => void }

export function ProjectPanel({ root, onRoot, name, onName, onSave, onOpen, dirty, onNew }: Props) {
  const [items, setItems] = useState<string[]>([]);
  const [armed, setArmed] = useState('');
  const [msg, setMsg] = useState('');
  const refresh = () => workspace.list(root).then(setItems).catch((e) => setMsg(String(e)));
  useEffect(() => { void refresh(); }, [root]);
  const attempt = async (f: () => Promise<void>) => { setMsg(''); try { await f(); } catch (e) { setMsg(String(e)); } await refresh(); };
  return (
    <div className="list form">
      <label>Working folder (full path, blank for Documents/Graft)<input value={root} onChange={(e) => onRoot(e.target.value)} /></label>
      <button className="btn" onClick={() => void attempt(async () => { const dir = await workspace.pick(); if (dir) onRoot(dir); })}>Choose folder…</button>
      <p className="hint">{dirty ? 'Unsaved changes' : 'All changes saved'}</p>
      <button className="btn" onClick={() => { if (dirty && armed !== ':new') { setArmed(':new'); return; } setArmed(''); onNew(); }}>{armed === ':new' ? 'Click again to discard unsaved changes' : 'New project'}</button>
      <label>Project name<input value={name} onChange={(e) => onName(e.target.value)} /></label>
      <button className="primary" onClick={() => void attempt(onSave)}>Save project (Ctrl+S)</button>
      {items.map((p) => (
        <div key={p} className="project-row">
          <button className="item" onClick={() => void attempt(async () => onOpen(await workspace.load(root, p)))}>{p}</button>
          <button className="btn" onClick={() => {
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
