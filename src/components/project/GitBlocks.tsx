import {useMemo,useState} from 'react';
import {compareBlocks} from '../../analysis/changes';
import {parseCode} from '../../languages/dynamic';
import {languageIndex} from '../../languages/importProject';
import {BUILTIN} from '../../languages/builtin';
import type {Stmt} from '../../types';
import './studio.css';

export function BlockDiff({before,after}:{before:Stmt[];after:Stmt[]}){
  const changes=useMemo(()=>compareBlocks(before,after),[before,after]);
  const [limit,more]=useState(80);
  return <section aria-label="Block differences">
    <p>{changes.length?changes.length+' added or removed blocks':'No mapped block changes. Review source for formatting and unmapped edits.'}</p>
    {changes.slice(0,limit).map((c,i)=><div className="review-block" key={i} data-change={c.side} style={{marginLeft:Math.min(10,c.depth)*10}}>
      <b>{c.side==='added'?'+ Added':'− Removed'}</b> {c.text}
    </div>)}
    {changes.length>limit&&<button className="btn" onClick={()=>more(limit+80)}>More changes</button>}
  </section>;
}
export function GitBlocks({path,sides}:{path:string;sides:[string,string]}){
  const [open,show]=useState(false);
  const pair=useMemo(()=>{
    if(!open)return;
    const lang=languageIndex(BUILTIN).get(path.split('.').pop()!.toLowerCase());
    if(!lang)return;
    try{
      return sides.map(source=>{
        if(!source.trim())return [];
        const parsed=parseCode(source,lang,undefined,undefined,{path});
        if(parsed.error||!parsed.prog)throw Error();
        return parsed.prog;
      });
    }catch{return;}
  },[open,sides,path]);
  return <details onToggle={e=>show(e.currentTarget.open)}>
    <summary>Compare visual blocks</summary>
    {open&&(pair?<BlockDiff before={pair[0]} after={pair[1]}/>:<p>Block mapping unavailable. Use the Git text diff below.</p>)}
  </details>;
}
