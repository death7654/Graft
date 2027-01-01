import type {RegionDraft} from '../../services/editorDrafts';
import {useMemo,useState,useRef,useLayoutEffect} from 'react';
import {replaceRegion,sourceRegions,type Region,type Header} from '../../languages/regions';
import type {ForeignFile} from '../../languages/importProject';
import './regions.css';
import {DatasetView} from './DatasetView';
import {isDataset} from '../../services/dataset';

function loadRules(key:string):Header[]{
  try {
    const value=JSON.parse(localStorage.getItem(key)??'[]');
    if(Array.isArray(value))return value.filter(x=>typeof x?.prefix==='string'&&/^\S{1,64}$/.test(x.prefix)&&typeof x.kind==='string'&&x.kind.trim()).slice(0,64);
  }catch { /* Local storage is optional. */ }
  return [];
}
type Recovery={recovered?:RegionDraft;onDraft?:(region:Region,text:string|null,caret?:number)=>void};
function RegionEditor({text,region,save,cancel,recovered,onDraft}:Recovery&{text:string;region:Region;save:(text:string)=>void;cancel:()=>void}){
  const [draft,set]=useState(()=>recovered?.text??text.slice(region.start,region.end));
  const input=useRef<HTMLTextAreaElement>(null);
  const caret=useRef(recovered?.caret);
  useLayoutEffect(()=>{
    if(caret.current!==undefined)input.current?.setSelectionRange(caret.current,caret.current);
  },[]);
  return <section className="region-edit">
    <textarea ref={input} autoFocus spellCheck={false} aria-label="Edit source block" value={draft} onChange={e=>{set(e.target.value);onDraft?.(region,e.target.value,e.target.selectionStart);}}/>
    <div><button className="primary" onClick={()=>save(replaceRegion(text,region,draft))}>Apply edit</button>
      <button className="btn" onClick={cancel}>Cancel</button></div>
  </section>;
}

type Props=Recovery&{file:ForeignFile;save:(text:string,typing:boolean)=>boolean|void;convert:()=>void};
export function SourceRegions(props:Props){
  const {path,text}=props.file;
  return isDataset(path)&&!props.recovered?<DatasetView owner={props.file} key={path} path={path} text={text} save={props.save}/>:<TextRegions {...props}/>;
}
function TextRegions({file,save,convert,recovered,onDraft}:Props){
  const {text,path}=file;
  const ext=path.split('/').pop()!.split('.').pop()!.toLowerCase();
  const key='graft-outline-v1:'+ext;
  const [rules,setRules]=useState(()=>loadRules(key));
  const [prefix,word]=useState(''),[kind,label]=useState('');
  const [query,search]=useState(''),[page,go]=useState(0);
  const [raw,toggle]=useState(()=>!recovered&&!!file.reason?.startsWith('Independent source file'));
  const [editing,edit]=useState<Region|null>(recovered?.region??null);
  // Replay can change region offsets while an untouched editor is open.
  // Dirty drafts are guarded by ProjectHistory before publishing the change.
  const previousText=useRef(text);
  useLayoutEffect(()=>{
    if(previousText.current!==text){
      previousText.current=text;
      edit(null);
    }
  },[text]);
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
      onChange={e=>save(replaceRegion(text,{...regions[0],start:0,end:text.length},e.target.value),true)}/>:
    editing?<RegionEditor text={text} region={editing} recovered={recovered} onDraft={onDraft}
      save={value=>{if(save(value,false)===false)return;onDraft?.(editing,null);edit(null);}}
      cancel={()=>{onDraft?.(editing,null);edit(null);}}/>:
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
