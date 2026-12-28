import {useMemo,useState} from 'react';
import {replaceRegion,sourceRegions,type Region,type Header} from '../../languages/regions';
import type {ForeignFile} from '../../languages/importProject';
import './regions.css';

function loadRules(key:string):Header[]{
  try {
    const value=JSON.parse(localStorage.getItem(key)??'[]');
    if(Array.isArray(value))return value.filter(x=>typeof x?.prefix==='string'&&/^\S{1,64}$/.test(x.prefix)&&typeof x.kind==='string'&&x.kind.trim()).slice(0,64);
  }catch { /* Local storage is optional. */ }
  return [];
}
function RegionEditor({text,region,save,cancel}:{text:string;region:Region;save:(text:string)=>void;cancel:()=>void}){
  const [draft,set]=useState(text.slice(region.start,region.end));
  return <section className="region-edit">
    <textarea autoFocus spellCheck={false} aria-label="Edit source block" value={draft} onChange={e=>set(e.target.value)}/>
    <div><button className="primary" onClick={()=>save(replaceRegion(text,region,draft))}>Apply edit</button>
      <button className="btn" onClick={cancel}>Cancel</button></div>
  </section>;
}

export function SourceRegions({file,save,convert}:{file:ForeignFile;save:(text:string)=>void;convert:()=>void}){
  const {text,path}=file;
  const ext=path.split('/').pop()!.split('.').pop()!.toLowerCase();
  const key='graft-outline-v1:'+ext;
  const [rules,setRules]=useState(()=>loadRules(key));
  const [prefix,word]=useState(''),[kind,label]=useState('');
  const [query,search]=useState(''),[page,go]=useState(0);
  const [raw,toggle]=useState(()=>file.reason?.startsWith('Independent source file')??false);
  const [editing,edit]=useState<Region|null>(null);
  const [error,report]=useState('');
  const regions=useMemo(()=>sourceRegions(text,rules),[text,rules]);
  const matches=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return q?regions.filter(r=>text.slice(r.start,r.end).toLowerCase().includes(q)):regions;
  },[text,regions,query]);
  const first=Math.min(page,Math.max(0,Math.ceil(matches.length/30)-1))*30;
  function update(next:Header[]){
    setRules(next);go(0);
    try{localStorage.setItem(key,JSON.stringify(next));report('');}catch{report('Rules apply to this session only.');}
  }
  return <div className="source-regions">
    <div className="region-tools">
      <button className="btn" disabled={!!editing} onClick={()=>toggle(!raw)}>{raw?'Source blocks':'Plain text'}</button>
      <button className="btn" disabled={!!editing} onClick={convert}>Try language pack</button>
      <small>Source only · Excluded from simulation</small>
    </div>
    {raw?<textarea className="text-source" aria-label="Edit project text file" spellCheck={false} value={text}
      onChange={e=>save(replaceRegion(text,{...regions[0],start:0,end:text.length},e.target.value))}/>:
    editing?<RegionEditor text={text} region={editing} save={value=>{edit(null);save(value);}} cancel={()=>edit(null)}/>:
    <div className="region-list">
      <details><summary>Customize blocks for .{ext}</summary>
        <p>Label sections by their first word. Rules stay on this device and only change the outline.</p>
        <form onSubmit={e=>{e.preventDefault();update([...rules.filter(r=>r.prefix!==prefix.toLowerCase()),{prefix:prefix.toLowerCase(),kind:kind.trim()}]);word('');label('');}}>
          <input aria-label="Leading word" placeholder="Leading word" maxLength={64} value={prefix} onChange={e=>word(e.target.value)}/>
          <input aria-label="Block label" placeholder="Block label" maxLength={45} value={kind} onChange={e=>label(e.target.value)}/>
          <button className="btn" disabled={!kind.trim()||!prefix||/\s/.test(prefix)||rules.length>=64}>Add rule</button>
        </form>
        {rules.map(r=><button key={r.prefix} className="btn" onClick={()=>update(rules.filter(x=>x!==r))}>{r.prefix} → {r.kind} ×</button>)}
        {error&&<p role="alert">{error}</p>}
      </details>
      <div className="region-tools">
        <input type="search" value={query} aria-label="Search source blocks" placeholder="Search source" onChange={e=>{search(e.target.value);go(0);}}/>
        <small>{matches.length?first+1:0}–{Math.min(matches.length,first+30)} of {matches.length}</small>
        <button className="btn" disabled={!first} onClick={()=>go(first/30-1)}>Previous</button>
        <button className="btn" disabled={first+30>=matches.length} onClick={()=>go(first/30+1)}>Next</button>
      </div>
      {matches.slice(first,first+30).map(r=><details key={r.start} className="region">
        <summary><b>{r.kind}</b> {r.title||'Blank'} <small> L{r.line}–{r.last}</small></summary>
        <pre>{text.slice(r.start,Math.min(r.end,r.start+4096))}{r.end-r.start>4096?'…':''}</pre>
        <button className="btn" onClick={()=>edit(r)}>Edit block</button>
      </details>)}
    </div>}
  </div>;
}
