import {isDataset} from '../../services/dataset';
import { useState, type ReactNode } from 'react';
import type { OutputFile, SourceFile } from '../../languages/project';

interface Props {
  packages?:string[]; refreshPackages?:()=>void; cached?:boolean;
  project: string; files: SourceFile[]; active: number; outputs: OutputFile[]; shown: number;
  onOpen: (i: number) => void; onAdd: (name: string) => string | null; onDelete: () => void;
  onFunction: (file: number, name: string) => void; onOutput: (i: number) => void;
  other: { path: string; reason: string }[]; onOther: (i: number) => void; onOpenFolder: () => void;
  onAddModule: (name: string) => string | null; onAddFiles: () => void; onAddLibrary: (name: string) => string | null; onRemoveLibrary: (name: string) => void;
}
type Node = { name: string; index?: number; children: Node[] };

/** Turns paths such as src/main.rs into folders. */
const tree = (paths: { name: string; index: number }[]) => {
  const root: Node[] = [];
  paths.forEach(({ name: path, index }) => {
    let level = root;
    const parts = path.split('/');
    parts.forEach((name, i) => {
      let node = level.find((n) => n.name === name);
      if (!node) { node = { name, children: [] }; level.push(node); }
      if (i === parts.length - 1) node.index = index;
      level = node.children;
    });
  });
  return root;
};

const Folder = ({ label, children }: { label: string; children: ReactNode }) => (
  <details open><summary>{label}</summary><div className="tree-children">{children}</div></details>
);

export function FileExplorer({ packages=[],refreshPackages,cached,project, files, active, outputs, shown, onOpen, onAdd, onDelete, onFunction, onOutput, other, onOther, onOpenFolder, onAddModule, onAddFiles, onAddLibrary, onRemoveLibrary }: Props) {
  const [filter, setFilter] = useState('');
  const [offset, setOffset] = useState(0);
  const match = (name: string) => name.toLowerCase().includes(filter.trim().toLowerCase());
  const blocks = files.map((file, index) => ({ file, index })).filter(({ file }) =>
    match(file.name) || file.program.some(s => s.kind === 'function' && match(s.name)));
  const text = other.map((file, index) => ({ file, index })).filter(x => match(x.file.path));
  const code = outputs.map((o, index) => ({ name: o.name, index })).filter(x => match(x.name));
  const count = Math.max(blocks.length, text.length, code.length);
  const size = 100;
  const startAt = offset >= count ? 0 : offset;
  const page = <T,>(items: T[]) => items.slice(startAt, startAt + size);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [armed, setArmed] = useState(-1);
  const [kind, setKind] = useState<'file' | 'module' | 'library'>('file');
  const start = (k: typeof kind) => { setKind(k); setDraft(''); setError(''); };
  const libs = (files[active]?.libs ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const create = () => {
    const problem = { file: onAdd, module: onAddModule, library: onAddLibrary }[kind](draft!.trim());
    setError(problem ?? '');
    if (!problem) setDraft(null);
  };
  const generated = (nodes: Node[]): ReactNode => nodes.map((n) => (n.children.length
    ? <Folder key={n.name} label={n.name}>{generated(n.children)}</Folder>
    : <button key={n.name} className={`leaf ${n.index === shown ? 'on' : ''}`} onClick={() => onOutput(n.index!)}>{n.name}</button>));

  return (
    <div className="tree">
      <div className="tree-add">
        <button className="primary" onClick={() => start('file')}>New file</button>
        <button className="btn" onClick={() => start('module')}>New module</button>
        <button className="btn" onClick={onAddFiles}>Add files…</button>
        <button className="btn" onClick={() => start('library')}>Add library</button>
      </div>
      <button className="btn" onClick={onOpenFolder}>Open folder…</button>
      {kind === 'library' && draft !== null && <p className="hint">Enter a package or version, such as numpy@2.1.0 as np. Graft saves the highest matching local release when available. Install missing dependencies in your runtime.</p>}
      {kind==='library'&&draft!==null&&<>
        <div className="tree-row"><span>{packages.length} {cached?'cached crates':'local packages'}</span>
          <button className="btn" onClick={refreshPackages}>Refresh</button></div>
        <datalist id="graft-packages">{packages.filter(p=>p.toLowerCase().includes(draft.toLowerCase())).slice(0,100).map(p=><option key={p} value={p}/>)}</datalist>
      </>}
      {draft !== null && <input list={kind==='library'?'graft-packages':undefined} autoFocus aria-label={`New ${kind} name`} placeholder={`${kind[0].toUpperCase()}${kind.slice(1)} name, then Enter`} value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') create(); if (e.key === 'Escape') setDraft(null); }} />}
      {error && <p className="err small">{error}</p>}
      <input aria-label="Find file or function" placeholder="Find file or function" value={filter}
        onChange={e => { setFilter(e.target.value); setOffset(0); }} />
      {count > size && <div className="tree-add">
        <button disabled={!startAt} onClick={() => setOffset(startAt - size)}>Previous</button>
        <span>{1 + startAt / size} / {Math.ceil(count / size)}</span>
        <button disabled={startAt + size >= count} onClick={() => setOffset(startAt + size)}>Next</button>
      </div>}
      <Folder label={project}>
        <Folder label="Blocks">
          {page(blocks).map(({ file: f, index: i }) => (
            <div key={i}>
              <div className="tree-row">
                <button className={`leaf ${i === active ? 'on' : ''}`} onClick={() => onOpen(i)}>{f.name}</button>
                {i === active && files.length > 1 && <button className="del" title="Delete this file" onClick={() => { if (armed !== i) { setArmed(i); return; } setArmed(-1); onDelete(); }}>{armed === i ? 'Confirm' : '×'}</button>}
              </div>
              <div className="tree-children">
                {f.program.map((s) => s.kind === 'function' && <button key={s.name} className="leaf fn" onClick={() => onFunction(i, s.name)}>{s.name}()</button>)}
              </div>
            </div>
          ))}
        </Folder>
        {page(text).some(x=>isDataset(x.file.path))&&<Folder label="Datasets">{page(text).filter(x=>isDataset(x.file.path)).map(({file,index})=><button className="leaf fn" key={file.path} onClick={()=>onOther(index)}>{file.path}</button>)}</Folder>}
        {page(text).some(x=>!isDataset(x.file.path)) && <Folder label="Text files">{page(text).filter(x=>!isDataset(x.file.path)).map(({ file: f, index: i }) => <button key={f.path} className="leaf fn" title={f.reason} onClick={() => onOther(i)}>{f.path}</button>)}</Folder>}
        {libs.length > 0 && <Folder label={`Libraries in ${files[active].name}`}>{libs.map((x) => <div key={x} className="tree-row"><span className="leaf fn">{x}</span><button className="del" title="Remove library" onClick={() => onRemoveLibrary(x)}>×</button></div>)}</Folder>}
        <Folder label="Generated code">{generated(tree(page(code)))}</Folder>
      </Folder>
    </div>
  );
}
