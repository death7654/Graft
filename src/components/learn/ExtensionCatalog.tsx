import './catalog.css';
import {useRef,useState} from 'react';
import {BUILTIN} from '../../languages/builtin';
import {appVersion,starter,verifyBundle,versionOrder,type Bundle} from '../../languages/bundle';
import {saveText} from '../../services/tauriBridge';
import type {useLanguagePacks} from '../../hooks/useLanguagePacks';
import {packLimits} from '../../languages/packLimits';

type Props=Pick<ReturnType<typeof useLanguagePacks>,'bundles'|'install'|'remove'|'isUser'>&{active:string};
type RecordEntry={bundle:Bundle;previous?:Bundle};
const storage='graft-offline-catalog-v1';
function read():RecordEntry[]{
  try{
    const rows:unknown=JSON.parse(localStorage.getItem(storage)??'[]');
    if(Array.isArray(rows))return rows.filter(v=>typeof v?.bundle?.id==='string'&&typeof v.bundle.publisher==='string'&&
      typeof v.bundle.release==='string'&&typeof v.bundle.docs==='string'&&typeof v.bundle.pack?.name==='string');
  }catch{/* Optional storage */}
  return [];
}
export function ExtensionCatalog({bundles,active,install,remove,isUser}:Props){
  const [entries,update]=useState(read);
  const [query,search]=useState('');
  const [pending,review]=useState<Bundle>();
  const [note,write]=useState('');
  const [status,tell]=useState('');
  const [busy,wait]=useState(false);
  const [confirm,ask]=useState('');
  const current=useRef(active);current.current=active;
  function store(rows:RecordEntry[]){
    localStorage.setItem(storage,JSON.stringify(rows));
    update(rows);
  }
  async function handle(work:()=>Promise<void>){
    if(busy)return;
    wait(true);tell('');
    try{await work();}catch(error){tell(String(error));}finally{wait(false);}
  }
  async function inspect(text:string){
    review(undefined);ask('');
    const {bundle,warnings}=await verifyBundle(text);
    review(bundle);write('');tell(warnings.join(' '));
  }
  async function enable(b:Bundle,rollback=false){
    const verified=await verifyBundle(JSON.stringify(b));
    const installed=bundles.find(x=>x.id===b.id);
    if(current.current===b.id)throw Error('Switch to another language first.');
    if(!installed&&isUser(b.id))throw Error('This ID is already used by a local pack.');
    const old=entries.find(e=>e.bundle.id===b.id);
    const prior=installed??old?.bundle;
    if(prior&&!rollback&&prior.sha256!==b.sha256&&versionOrder(b.release,prior.release)<=0)
      throw Error('An upgrade requires a newer release. Use Roll back for the stored previous release.');
    if(prior&&prior.publisher!==b.publisher)throw Error('Publisher changed. Remove the old bundle before replacing it.');
    const previous=prior?.sha256===b.sha256?old?.previous:prior;
    const before=entries;
    const next=[{bundle:verified.bundle,previous},...entries.filter(e=>e.bundle.id!==b.id)];
    store(next);
    try{
      const result=await install([{name:b.id+'.json',text:JSON.stringify(verified.bundle)}],verified.bundle.sha256);
      if(result.errors.length)throw Error(result.errors.join(' '));
    }catch(e){store(before);throw e;}
    review(undefined);ask('');tell(b.pack.name+' enabled.');
  }
  const rows=entries.map(e=>({...e,bundle:bundles.find(b=>b.id===e.bundle.id)??e.bundle}));
  for(const bundle of bundles)if(!rows.some(e=>e.bundle.id===bundle.id))rows.push({bundle,previous:undefined});
  const match=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase());
  return <details className="extension-catalog"><summary>Extension catalog · Graft {appVersion}</summary>
    <p>Offline bundles only. No code is downloaded or run. Verify the digest separately with a trusted publisher before installing.</p>
    <input type="search" placeholder="Search name or publisher" aria-label="Search extensions" value={query} onChange={e=>search(e.target.value)}/>
    <fieldset disabled={busy}>
      <label>Review a bundle<input type="file" accept=".json" onChange={e=>{
        const f=e.target.files?.[0];e.target.value='';
        if(f)void handle(async()=>{
          review(undefined);
          if(f.size>packLimits.fileBytes)throw Error('Maximum bundle size is 2 MiB.');
          await inspect(await f.text());
        });
      }}/></label>
      <button className="btn" onClick={()=>void handle(async()=>{await inspect(JSON.stringify(await starter()));})}>Try SDK starter</button>
      {pending&&<article>
        <strong>{pending.pack.name} · {pending.release}</strong>
        <p>Publisher (self-declared) · {pending.publisher}</p>
        <p>Compatible · {pending.minimum}–{pending.maximum} · {pending.base} grammar · {pending.fixtures.length} fixtures</p>
        <p>Declarative templates and simulation. No executable plugin permissions. Review generated code before Native Run.</p>
        <code>SHA-256 · {pending.sha256}</code>
        <p>{pending.docs}</p>
        {pending.pack.customBlocks?.length} custom blocks
        <button className="btn" onClick={()=>void handle(()=>enable(pending))}>{isUser(pending.id)?'Approve upgrade':'Approve install'}</button>
        <button className="btn" onClick={()=>review(undefined)}>Cancel</button>
        <button className="btn" onClick={()=>void handle(async()=>{await saveText(pending.id+'.graftpack.json',JSON.stringify(pending,null,2));})}>Export bundle</button>
        <textarea placeholder="Describe an issue without private data" aria-label="Extension review notes" value={note} onChange={e=>write(e.target.value)}/>
        <button className="btn" disabled={!note.trim()} onClick={()=>void handle(async()=>{
          const {id,publisher,release,sha256}=pending;
          await saveText('graft-extension-report.json',JSON.stringify({appVersion,id,publisher,release,sha256,note},null,2));
          tell('Report prepared locally. Nothing was submitted.');
        })}>Export issue report</button>
      </article>}
      {rows.filter(({bundle:b})=>match([b.id,b.pack.name,b.publisher].join(' '))).map(({bundle:b,previous})=>{
        const enabled=bundles.some(x=>x.id===b.id);
        return <article key={b.id}>
          <strong>{b.pack.name} · {b.release}</strong><p>{b.publisher} · {enabled?'Enabled':'Disabled'}</p>
          <button className="btn" onClick={()=>void handle(()=>inspect(JSON.stringify(b)))}>Review</button>
          <button className="btn" disabled={active===b.id} onClick={()=>void handle(async()=>{
            if(!enabled)return enable(b);
            store(rows);await remove(b.id);tell('Disabled. Projects have not been changed.');
          })}>{enabled?'Disable':'Enable'}</button>
          {previous&&<button className="btn" disabled={active===b.id} onClick={()=>void handle(()=>enable(previous,true))}>Roll back to {String(previous.release)}</button>}
          <button className="btn" disabled={active===b.id} onClick={()=>void handle(async()=>{
            if(confirm!==b.id){ask(b.id);return;}
            if(enabled)await remove(b.id);
            store(entries.filter(e=>e.bundle.id!==b.id));ask('');review(undefined);tell('Removed local bundle and rollback copy.');
          })}>{confirm===b.id?'Confirm removal':'Remove'}</button>
          {active===b.id&&<small>Switch languages before changing this pack.</small>}
        </article>;
      })}
    </fieldset>
    <p role="status">{busy?'Processing extension…':status}</p>
    {BUILTIN.filter(p=>match(p.name+' Graft '+p.id)).map(p=><details key={p.id}><summary>{p.name} · bundled</summary>
      <p>Graft · {p.version} · included with this release · {p.syntax?.grammar} grammar. Native execution is separately approved.</p></details>)}
  </details>;
}
