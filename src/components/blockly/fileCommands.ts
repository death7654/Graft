import {walkStmts} from '../../types/ast';
import type {Stmt} from '../../types';
import type {SourceFile} from '../../languages/project';
import type {SourceRecord} from '../../languages/sourceIR';
import {requiresStart} from '../../languages/startPoint';
import type {ProgramCommands} from './programCommands';

export type EntryChange={from:string|null;to:string|null};
export type FileEdit=
  | {kind:'apply';program:Stmt[];hasMain?:boolean;source:SourceRecord}
  | {kind:'sample'|'recent';program:Stmt[]}
  | {kind:'clear'}
  | {kind:'function';definition:Extract<Stmt,{kind:'function'}>}
  | {kind:'start';call?:string};

export type FileCommit={program:Stmt[];hasMain?:boolean;source?:SourceRecord;pin?:EntryChange};

// Replaying an old file edit must never override a later project preference.
// Resolve names at replay time so removing an unrelated tab cannot shift the target.
export function commitFile(files:SourceFile[],active:number,change:FileCommit){
  const {program,hasMain,source,pin}=change;
  let target=-1;
  let repin=false;
  if(pin&&(files.find(file=>file.entry)?.name??null)===pin.from){
    target=files.findIndex(file=>file.name===pin.to);
    repin=pin.to===null||(target>=0&&files.filter(file=>file.name===pin.to).length===1);
  }
  return files.map((file,i)=>{
    const updated=i===active?{...file,program,hasMain,appliedSource:source}:file;
    return repin?{...updated,entry:i===target||undefined}:updated;
  });
}

export function dispatchFile(commands:ProgramCommands,files:SourceFile[],active:number,language:string,edit:FileEdit):FileCommit{
  const current=files[active];
  if(!current)throw Error('The active file is no longer available.');
  let next:Stmt[];
  let source:SourceRecord|undefined;
  let hasMain=false;
  let pin:EntryChange|undefined;
  switch(edit.kind){
    case 'apply':
      next=edit.program;
      source=edit.source;
      hasMain=!!edit.hasMain;
      break;
    case 'sample':case 'recent':next=edit.program;break;
    case 'clear':next=[];break;
    case 'function':{
      // Read the live blocks. React's program can lag behind by one frame.
      const program=commands.currentProgram();
      const fn=structuredClone(edit.definition);
      walkStmts([fn],stmt=>{stmt.id=crypto.randomUUID();});
      const matches=program.filter(s=>s.kind==='function'&&s.name===fn.name);
      if(matches.length>1)throw Error('Several functions have this name. Choose a unique function name.');
      if(matches.length)fn.id=matches[0].id;
      next=matches.length?program.map(s=>s===matches[0]?fn:s):[...program,fn];
      hasMain=!!current.hasMain;
      source=current.appliedSource;
      break;
    }
    case 'start':{
      next=commands.currentProgram();
      if(edit.call!==undefined){
        const candidates=next.filter(s=>s.kind==='function'&&s.name===edit.call&&!s.params.length);
        if(candidates.length!==1)throw Error('Choose a unique function with no arguments.');
        next=[...next,{kind:'invoke',id:crypto.randomUUID(),name:edit.call,args:[]}];
      }
      hasMain=true;
      source=current.appliedSource;
      const from=files.find(file=>file.entry)?.name??null;
      if(from!==current.name){
        if(files.filter(file=>file.name===current.name).length!==1)
          throw Error('Give the entry file a unique name first.');
        pin={from,to:current.name};
      }
      break;
    }
  }
  const entry=hasMain&&requiresStart(language)&&!next.some(s=>s.kind==='custom'&&s.block.endsWith('.native_unit'));
  const program=commands.dispatch({type:'replace',program:next,entry,hasMain,source,pin,
    previousMain:current.hasMain,previousSource:current.appliedSource});
  return {program,hasMain,source,pin};
}
