import {fuzzyMatch} from '../../analysis/experiment';
import type {FunctionRename} from '../../services/projectHistory';
import {Calls} from './Calls';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SourceFile,resolveModules } from '../../languages/project';
import type { Menu } from '../layout/MenuBar';
import type {SymbolSearch} from '../../analysis/symbolSearch';
import type {SymbolResult} from '../../analysis/symbolCatalog';

export function Navigate({files,menus,graph,jump,close,replace,keywords,search}:{
  search:SymbolSearch;
  replace:(edit:FunctionRename)=>void; keywords:string[]; files:SourceFile[]; menus:Menu[]; graph:ReturnType<typeof resolveModules>;
  jump:(file:number,id?:string)=>void; close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const [tab,setTab]=useState('Symbols');
  const [answer,setAnswer]=useState<{files:SourceFile[];query:string;page:number;result:SymbolResult}>();
  const [status,setStatus]=useState('Indexing symbols…');
  const result=answer?.files===files&&answer.query===query&&answer.page===page?answer.result:undefined;
  useEffect(()=>{
    if(tab!=='Symbols')return;
    let live=true;
    setStatus('Searching symbols…');
    search.search(files,query,page,n=>{
      if(live)setStatus('Indexed '+n+' of '+files.length+' files');
    }).then(result=>{
      if(live&&result)setAnswer({files,query,page,result});
    }).catch(()=>{if(live)setStatus('Indexing failed. Reopen project search to retry.');});
    return ()=>{live=false;search.cancel();};
  },[search,files,tab,query,page]);
  useEffect(()=>{dialog.current?.showModal();},[]);
  const rows=useMemo(()=>{
    const results:{title:string;hint:string;go:()=>void}[]=[];
    const q=query.trim().toLowerCase();
    const match=(s:string)=>fuzzyMatch(s.toLowerCase(),q);
    let skip=page*40;
    function add(title:string,hint:string,go:()=>void) {
      if (skip>0) { skip--; return; }
      results.push({title,hint,go});
    }
    if (tab==='Commands') {
      for (const menu of menus) for (const item of menu.items) {
        if (match(item.label)) add(item.label, menu.label+' '+(item.kbd??''),item.onClick);
      }
    } else if (tab==='Files') {
      for (let i=0;i<files.length && results.length<41;i++) {
        const file=files[i], path=file.original?.path??file.name;
        if (match(path)) add(path,file.program.length+' top-level blocks',()=>jump(i));
      }
    } else if (tab==='Imports') {
      const order=new Map(files.map((f,i)=>[f,i]));
      outer: for (const [source,edges] of graph.edges) for (const [target,names] of edges) {
        const title=source.name+' \u2192 '+target.name, hint=names.join(', ');
        if (match(title+' '+hint)) add(title,hint,()=>jump(order.get(target)!));
        if (results.length>40) break outer;
      }
    } else if(tab==='Symbols'&&result){
      skip=0;
      for(const site of result.hits)
        add(site.symbol,site.role+' \u00b7 '+files[site.file].name+(site.scope?' / '+site.scope:''),()=>jump(site.file,site.block));
    }
    return results;
  },[page,tab,files,query,result,graph,menus,jump]);
  const run=(go:()=>void)=>{close();go();};
  return <dialog ref={dialog} className="graft-dialog navigate" aria-label="Navigate project" onCancel={close}>
    <button className="btn" style={{float:'right'}} onClick={close}>Close</button>
    <h2>Navigate project</h2>
    <div>{['Symbols','Calls','Files','Imports','Commands'].map(t=><button className="btn" key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setQuery('');setPage(0);}}>{t}</button>)}</div>
    {tab==='Calls'?<Calls files={files} keywords={keywords} jump={(f,id)=>run(()=>jump(f,id))} replace={f=>{replace(f);close();}}/>:<>
    <input autoFocus aria-label="Search project" placeholder={tab==='Symbols'?'Search by name or =exactName':'Search '+tab.toLowerCase()} value={query}
      onChange={e=>{setQuery(e.target.value);setPage(0);}} onKeyDown={e=>{if (e.key==='Enter' && rows.length) run(rows[0].go);}}/>
    <p className="hint" role="status">{tab==='Imports'?'Reachable from the open file':tab==='Symbols'?result?result.count+' named occurrences across scopes':status:files.length+' project files'}</p>
    <div className="nav-results">
      {rows.slice(0,40).map((r,i)=><button className="item" key={i} onClick={()=>run(r.go)}>{r.title}<small>{r.hint}</small></button>)}
      {!rows.length && (tab!=='Symbols'||result) && <p>No matches</p>}
    </div>
    <button className="btn" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
    <button className="btn" disabled={rows.length<41} onClick={()=>setPage(page+1)}>Next</button>
    </>}
  </dialog>;
}
