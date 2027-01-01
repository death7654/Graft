import {useEffect,useMemo,useRef,useState} from 'react';
import type {Draft} from '../../services/drafts';
import type {Stmt} from '../../types';
import {sampleProgram,SAMPLES} from '../../languages/samplePrograms';
import {requiresStart} from '../../languages/startPoint';
import {BlockDiff} from './GitBlocks';
import './studio.css';

export type Point={at:string;language:string;program:Stmt[];project?:Draft};
export function starters(language:string):Draft[]{
  const main=requiresStart(language);
  const project=(name:string,program:Stmt[]):Draft=>({
    name,active:0,language,mode:'copy',files:[{name:'main',program,hasMain:main}],other:[]
  });
  const modular=project('functions-workshop',[{kind:'print',id:'show',value:{k:'call',name:'double_value',args:[{k:'num',v:21}]}}]);
  modular.files.push({name:'math_helpers',hasMain:false,program:[
    {kind:'function',name:'double_value',id:'double',params:['n'],body:[
      {id:'answer',kind:'return',value:{k:'bin',op:'*',a:{k:'var',n:'n'},b:{k:'num',v:2}}}
    ]}
  ]});
  const dataset=project('data-workshop',sampleProgram(1));
  dataset.other.push({path:'scores.csv',text:'name,score\nA,72\nB,95\nC,60\nD,88\n',reason:'Practice dataset'});
  return [modular,dataset,...SAMPLES.map((sample,i)=>project(sample.title.toLowerCase().replace(/\W+/g,'-'),sampleProgram(i)))];
}

type Props={current:Draft;recent:Point[];initial:'templates'|'timeline'|Point;close:()=>void;
  restore:(point:Point)=>void;capture:()=>void;undo?:string;redo?:string;replay:(action:'undo'|'redo')=>void};
export function WorkspaceTimeline({current,recent,initial,close,restore,capture,undo,redo,replay}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{dialog.current?.showModal();},[]);
  const templates=initial==='templates';
  const options=useMemo<Point[]>(()=>templates?starters(current.language).map(project=>({
    project,at:'Template',language:current.language,program:project.files[0].program
  })):recent,[templates,current.language,recent]);
  const [selected,select]=useState<Point|undefined>(typeof initial==='string'?undefined:initial);
  const [file,choose]=useState(0);
  const previous=current.files[current.active];
  const target=selected?.project;
  const entries=useMemo(()=>{
    if(!target)return [];
    const existing=new Map(current.files.map(f=>[f.original?.path??f.name,f]));
    const pairs=target.files.map(f=>{
      const name=f.original?.path??f.name,old=existing.get(name);
      existing.delete(name);
      return {name,before:old?.program??[],after:f.program,state:old?'Compare':'Added'};
    });
    for(const [name,f] of existing)pairs.push({name,before:f.program,after:[],state:'Removed'});
    return pairs;
  },[current,target]);
  const attachments=useMemo(()=>{
    if(!target)return [];
    const old=new Map(current.other.map(f=>[f.path,f.text]));
    const changes:string[]=[];
    for(const f of target.other){
      if(!old.has(f.path))changes.push('Added · '+f.path);
      else if(old.get(f.path)!==f.text)changes.push('Changed · '+f.path);
      old.delete(f.path);
    }
    for(const name of old.keys())changes.push('Removed · '+name);
    return changes;
  },[current,target]);
  const item=entries[file];
  return <dialog className="graft-dialog project-studio" ref={dialog} onCancel={close} aria-label="Project history and templates">
    <button className="btn" style={{float:'right'}} onClick={close}>Close</button>
    <h2>{templates?'Project templates':'Restore points'}</h2>
    {!templates&&<>
      <button className="btn" onClick={()=>{capture();select(undefined);}}>Create restore point</button>
      <button className="btn" disabled={!undo} onClick={()=>{replay('undo');select(undefined);}}>Undo project {undo}</button>
      <button className="btn" disabled={!redo} onClick={()=>{replay('redo');select(undefined);}}>Redo project {redo}</button>
      <p>Project history covers workspace operations. Use the editor’s Undo for individual block or text edits.</p>
    </>}
    <div className="restore-points">{options.map((r,i)=><button className="btn" key={i} aria-pressed={selected===r}
      onClick={()=>{select(r);choose(r.project?.active??0);}}>
      {r.project?.name??'File snapshot'} · {r.language} · {r.at}
    </button>)}</div>
    {!selected?<p>Select a {templates?'template':'restore point'} to compare it with your workspace.</p>:<>
      <h3>{current.name} → {target?.name??previous.name}</h3>
      {target&&<>
        <p>{target.files.length} block files · {target.other.length} attachments · {(target.editors?.length??0)+(target.regions?.length??0)} pending edits</p>
        <select aria-label="Compare file" value={file} onChange={e=>choose(+e.target.value)}>
          {entries.map((row,i)=><option key={i} value={i}>{row.state} · {row.name}</option>)}
        </select>
        {!!attachments.length&&<details><summary>Attachment changes ({attachments.length})</summary>{attachments.map(name=><p key={name}>{name}</p>)}</details>}
      </>}
      <BlockDiff before={item?.before??previous.program} after={item?.after??selected.program}/>
      <p>The current project will be kept in Recent. Only the five newest points are retained. Files on disk stay unchanged.</p>
      <button className="btn" onClick={()=>restore(selected)}>{templates?'Create from template':target?'Restore workspace':'Restore active file'}</button>
    </>}
  </dialog>;
}
