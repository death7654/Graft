import {useEffect,useMemo,useRef,useState} from 'react';
import type {LanguageConfigJSON} from '../../types';

const storageKey='graft.toolbox.removed.v1';
const key=(language:string,kind:'api'|'package',id:string)=>JSON.stringify([language,kind,id]);
export const manageButton={kind:'button',text:'Manage external modules',callbackKey:'GRAFT_MANAGE_MODULES'};

function readRemoved(){
  try{
    const value:unknown=JSON.parse(localStorage.getItem(storageKey)??'[]');
    if(Array.isArray(value))return new Set(value.filter((s):s is string=>typeof s==='string'));
  }catch{ /* Preferences are optional. */ }
  return new Set<string>();
}

export function useToolboxModules(lang:LanguageConfigJSON,packages?:string[]){
  const [removed,setRemoved]=useState(readRemoved);
  const [open,show]=useState(false);
  const [temporary,warn]=useState(false);
  const visible=useMemo(()=>({
    ...lang,categories:lang.categories.filter(c=>!c.id.startsWith('api_')||!removed.has(key(lang.id,'api',c.id)))
  }),[lang,removed]);
  const available=useMemo(()=>packages?.filter(name=>!removed.has(key(lang.id,'package',name))),[lang.id,packages,removed]);

  function toggle(id:string){
    const next=new Set(removed);
    if(!next.delete(id))next.add(id);
    try{localStorage.setItem(storageKey,JSON.stringify([...next]));warn(false);}
    catch{warn(true);}
    setRemoved(next);
  }
  return {visible,available,manage:()=>show(true),dialog:open&&<ModuleDialog lang={lang} packages={packages}
    removed={removed} temporary={temporary} toggle={toggle} close={()=>show(false)}/>};
}

function ModuleDialog({lang,packages,removed,temporary,toggle,close}:{
  lang:LanguageConfigJSON;packages?:string[];removed:Set<string>;temporary:boolean;
  toggle:(id:string)=>void;close:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,search]=useState('');
  const [limit,more]=useState(50);
  useEffect(()=>{dialog.current?.showModal();},[]);
  const entries=useMemo(()=>[
    ...lang.categories.filter(c=>c.id.startsWith('api_')).map(c=>({
      id:key(lang.id,'api',c.id),name:c.name,kind:'API blocks'
    })),
    ...(packages??[]).map(name=>({id:key(lang.id,'package',name),name,kind:'Package'}))
  ],[lang,packages]);
  const prefix=query.trim().toLowerCase();
  const matches=prefix?entries.filter(item=>item.name.toLowerCase().includes(prefix)):entries;
  return <dialog ref={dialog} className="graft-dialog" aria-label="External modules"
    style={{width:'min(460px,92vw)',padding:20}} onCancel={close}>
    <h3>{lang.name} · External modules</h3>
    <p className="hint">Remove modules from this language’s toolbox. Existing blocks, imports and installed packages stay intact.</p>
    <input autoFocus aria-label="Search modules" type="search" placeholder="Find a module"
      style={{width:'100%',marginBottom:10}} value={query} onChange={e=>{search(e.target.value);more(50);}}/>
    {temporary&&<p role="alert">Could not save this preference. Changes are temporary.</p>}
    <div style={{maxHeight:'45vh',overflow:'auto'}}>
      {!matches.length&&<p>No matching external modules.</p>}
      {matches.slice(0,limit).map(item=>{
        const action=removed.has(item.id)?'Restore':'Remove';
        return <div key={item.id} style={{display:'flex',alignItems:'center',gap:12,padding:'8px 0',borderBottom:'1px solid var(--line)'}}>
          <div style={{flex:1,overflowWrap:'anywhere'}}>{item.name}<br/><small>{item.kind}</small></div>
          <button type="button" className="btn" aria-label={action+' '+item.kind+' '+item.name}
            onClick={()=>toggle(item.id)}>{action}</button>
        </div>;
      })}
      {matches.length>limit&&<button type="button" className="btn" onClick={()=>more(limit+50)}>Show more</button>}
    </div>
    <button type="button" className="primary" style={{marginTop:14}} onClick={close}>Done</button>
  </dialog>;
}
