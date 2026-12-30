import {useMemo,useState} from 'react';
import type { SourceFile } from '../../languages/project';
import {resolveCalls} from '../../analysis/calls';
import type {FunctionRename} from '../../services/projectHistory';

export function Calls({files,jump,replace,keywords}:{
  files:SourceFile[]; jump:(file:number,id:string)=>void;replace:(edit:FunctionRename)=>void;keywords:string[];
}) {
  const graph=useMemo(()=>resolveCalls(files),[files]);
  const [key,select]=useState('');
  const [query,search]=useState('');
  const [next,setNext]=useState('');
  const [error,setError]=useState('');
  const [limit,more]=useState(40);
  const choices=graph.definitions.filter(d=>(files[d.file].name+'.'+d.name).toLowerCase().includes(query.toLowerCase()));
  const current=graph.definitions.find(d=>d.key===key);
  const names=new Map(graph.definitions.map(d=>[d.key,files[d.file].name+'.'+d.name]));
  const to=graph.incoming.get(key)??[], from=graph.links.get(key)??[];
  const affected=useMemo(()=>{
    const counts=new Map<number,number>();
    if(current){
      counts.set(current.file,0);
      for(const call of graph.incoming.get(current.key)??[])counts.set(call.file,(counts.get(call.file)??0)+1);
    }
    return [...counts];
  },[graph,current]);
  const issues=graph.calls.filter(c=>c.status!=='resolved');
  const pick=(id:string)=>{select(id);setNext('');setError('');more(40);};
  const rename=()=>{
    try {
      if (keywords.includes(next)) throw Error('Reserved keyword in the current language.');
      if(!current)throw Error('Select a function to rename.');
      const {file,block,name}=current;
      replace({kind:'refactor',target:{file,block,name},to:next});
      pick('');
    } catch(e) {setError(String(e));}
  };
  return <section className="call-browser">
    <p className="hint">{graph.definitions.length} functions &middot; {graph.calls.length} calls &middot; {issues.length} need review</p>
    {current ? <>
      <button className="btn" onClick={()=>pick('')}>All functions</button>
      <h3>{names.get(key)}({current.params.join(', ')})</h3>
      <button className="btn" onClick={()=>jump(current.file,current.block)}>Open definition</button>
      <h4>Called by ({to.length})</h4>
      {to.slice(0,limit).map((c,i)=><button key={i} className="item" onClick={()=>jump(c.file,c.block)}>
        {names.get(c.caller)??files[c.file].name} &rarr; {current.name} ({c.args.length} arguments)</button>)}
      <h4>Calls ({from.length})</h4>
      {from.slice(0,limit).map((c,i)=><button key={i} className="item" onClick={()=>c.target?pick(c.target.key):jump(c.file,c.block)}>
        {current.name} &rarr; {c.target?names.get(c.target.key):c.name} &middot; {c.status}</button>)}
      <details><summary>Rename in block files</summary>
        <p>Updates the definition and {to.length} {to.length===1?'call':'calls'} across {affected.length} block {affected.length===1?'file':'files'}.</p>
        <ul>{affected.slice(0,limit).map(([file,count])=><li key={file}>
          {files[file].name} &middot; {file===current.file?'definition and ':''}{count} {count===1?'call':'calls'}
        </li>)}</ul>
        {affected.length>limit&&<button className="btn" onClick={()=>more(limit+40)}>Show more files</button>}
        <p className="hint">Use File &rarr; Undo project to reverse the rename. Original source, unapplied drafts and external libraries stay unchanged.</p>
        <input value={next} aria-label="New function name" onChange={e=>setNext(e.target.value)}/>
        <button className="btn" disabled={!next||next===current.name} onClick={rename}>Apply rename</button>
        {error && <p role="alert">{error}</p>}
      </details>
    </> : <>
      <input aria-label="Find function" placeholder="Filter functions" value={query} onChange={e=>{search(e.target.value);more(40);}}/>
      {choices.slice(0,limit).map(d=><button className="item" key={d.key} onClick={()=>pick(d.key)}>{names.get(d.key)} &middot; {graph.incoming.get(d.key)?.length??0} calls</button>)}
      {issues.length>0 && <details open><summary>Review calls</summary>
        <p className="hint">External calls may come from libraries. Resolution uses block scopes.</p>
        {issues.slice(0,limit).map((c,i)=><button className="item" key={i} onClick={()=>jump(c.file,c.block)}>
          {files[c.file].name} &rarr; {c.name} &middot; {c.status==='arity'?'expected '+c.target?.params.length+', received '+c.args.length:c.status}</button>)}
      </details>}
    </>}
    {Math.max(...(current?[to.length,from.length]:[choices.length,issues.length]))>limit && <button className="btn" onClick={()=>more(limit+40)}>Show more</button>}
  </section>;
}
