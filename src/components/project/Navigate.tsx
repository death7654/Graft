import {textMatches,type TextHit} from '../../analysis/textMatches';
import {offlineTopics} from '../learn/StartHere';
import {walkStmts} from '../../types/ast';
import type {CodeLine} from '../../types';
import {fuzzyMatch} from '../../analysis/experiment';
import type {FunctionRename} from '../../services/projectHistory';
import {Calls} from './Calls';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SourceFile,resolveModules } from '../../languages/project';
import type { Menu } from '../layout/MenuBar';
import type {SymbolSearch} from '../../analysis/symbolSearch';
import type {SymbolResult} from '../../analysis/symbolCatalog';

export function Navigate({files,menus,graph,jump,close,replace,keywords,search,commands,lines,code,help,attachments,attachment}:{
  commands?:boolean;lines?:CodeLine[];code?:(index:number)=>void;help?:(title:string)=>void;
  attachments?:{path:string;text?:string}[];attachment?:(index:number)=>void;
  search:SymbolSearch;
  replace:(edit:FunctionRename)=>void; keywords:string[]; files:SourceFile[]; menus:Menu[]; graph:ReturnType<typeof resolveModules>;
  jump:(file:number,id?:string)=>void; close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const [tab,setTab]=useState(commands?'Commands':'Symbols');
  const [sources,setSources]=useState<TextHit[]>([]);
  const [scanning,scan]=useState(false);
  useEffect(()=>{
    setSources([]);
    if(tab!=='Source'||!query.trim()){scan(false);return;}
    const controller=new AbortController();
    scan(true);
    const timeout=setTimeout(()=>{
      const docs=files.map((f,file)=>({file,attachment:false,path:f.original?.path??f.name,
        text:f.appliedSource?.text??f.original?.text??''}));
      attachments?.forEach((f,file)=>docs.push({file,attachment:true,path:f.path,text:f.text??''}));
      void textMatches(docs,query,page*40,controller.signal).then(hits=>{
        if(!controller.signal.aborted){setSources(hits);scan(false);}
      });
    },150);
    return ()=>{clearTimeout(timeout);controller.abort();};
  },[files,attachments,query,page,tab]);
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
        if (!item.disabled&&match(item.label)) add(item.label, menu.label+' '+(item.kbd??''),item.onClick);
      }
    } else if (tab==='Files') {
      for (let i=0;i<files.length && results.length<41;i++) {
        const file=files[i], path=file.original?.path??file.name;
        if (match(path)) add(path,file.program.length+' top-level blocks',()=>jump(i));
      }
      if(attachment&&attachments)for(let i=0;i<attachments.length&&results.length<41;i++){
        const path=attachments[i].path;
        if(match(path))add(path,'Project attachment',()=>attachment(i));
      }
    } else if(tab==='Help'&&help){
      for(const {title,body} of offlineTopics)if(match(title+' '+body))add(title,body.slice(0,100),()=>help(title));
    } else if(tab==='Code'&&lines&&code){
      for(let i=0;i<lines.length&&results.length<41;i++){
        const text=lines[i].text.trim();
        if(text&&text.toLowerCase().includes(q))add(text.slice(0,180),'Generated line '+(i+1),()=>code(i));
      }
    } else if(tab==='Source'){
      skip=0;
      for(const hit of sources)add(hit.excerpt,hit.path+' · line '+hit.line,()=>{
        if(hit.attachment)attachment?.(hit.file);else jump(hit.file);
      });
    } else if(tab==='Blocks'){
      for(let i=0;i<files.length&&results.length<41;i++){
        walkStmts(files[i].program,s=>{
          if(results.length>=41)return;
          const title=s.kind==='custom'?s.block+' '+Object.values(s.fields).join(' '):s.kind+('name' in s?' '+s.name:'');
          if(match(title))add(title.slice(0,160),files[i].name,()=>jump(i,s.id));
        });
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
  },[page,tab,files,query,result,graph,menus,jump,lines,code,help,attachment,attachments,sources]);
  const [choice,highlight]=useState(0);
  useEffect(()=>highlight(0),[tab,page,query]);
  const run=(go:()=>void)=>{dialog.current?.close();close();go();};
  return <dialog ref={dialog} className="graft-dialog navigate" aria-label="Navigate project" onCancel={close}>
    <button className="btn" style={{float:'right'}} onClick={close}>Close</button>
    <h2>{tab==='Commands'?'Command palette':'Navigate project'}</h2>
    <div>{['Commands','Files','Blocks','Code','Source','Symbols','Calls','Imports','Help'].map(t=><button className="btn" key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setQuery('');setPage(0);}}>{t}</button>)}</div>
    {tab==='Calls'?<Calls files={files} keywords={keywords} jump={(f,id)=>run(()=>jump(f,id))} replace={f=>{replace(f);close();}}/>:<>
    <input autoFocus aria-label="Search project" placeholder={tab==='Symbols'?'Search by name or =exactName':'Search '+tab.toLowerCase()} value={query}
      onChange={e=>{setQuery(e.target.value);setPage(0);}} onKeyDown={e=>{if(e.nativeEvent.isComposing)return;
        if(e.key==='Enter'&&rows[choice])run(rows[choice].go);
        if((e.key==='ArrowDown'||e.key==='ArrowUp')&&rows.length){
          e.preventDefault();
          const n=Math.max(0,Math.min(39,rows.length-1,choice+(e.key==='ArrowDown'?1:-1)));
          highlight(n);dialog.current?.querySelectorAll('.nav-results button')[n]?.scrollIntoView({block:'nearest'});
        }}}/>
    <p className="hint" role="status">{tab==='Imports'?'Reachable from the open file':tab==='Symbols'?result?result.count+' named occurrences across scopes':status:tab==='Source'?scanning?'Searching source…':'Search applied or imported text and attachments. Select a result to open its file.':tab==='Code'?'Generated code in the active output':tab==='Help'?'Offline help and glossary':tab==='Files'?(files.length+(attachments?.length??0))+' project files':'Choose a result or press Enter'}</p>
    <div className="nav-results">
      {rows.slice(0,40).map((r,i)=><button className="item" aria-current={choice===i} style={choice===i?{background:"var(--hl)"}:undefined} key={i} onClick={()=>run(r.go)}>{r.title}<small>{r.hint}</small></button>)}
      {!rows.length && !scanning && (tab!=='Source'||query.trim()) && (tab!=='Symbols'||result) && <p>No matches</p>}
    </div>
    <button className="btn" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
    <button className="btn" disabled={rows.length<41} onClick={()=>setPage(page+1)}>Next</button>
    </>}
  </dialog>;
}
