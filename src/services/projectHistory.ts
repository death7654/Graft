import {renameFunction,type FunctionTarget} from '../analysis/calls';
import {applyBatch,validateBatch,type Batch} from './projectBatch';
import type {ForeignFile} from '../languages/importProject';
import type {RegionDraft} from './editorDrafts';
import {validateFiles} from './validateProject';
import type {ImportMode,SourceFile} from '../languages/project';
import type {StoredHistory} from '../components/blockly/programCommands';
import type {EditorDraft} from './editorDrafts';

export type ProjectState={
  language?:string;other?:ForeignFile[];regions?:RegionDraft[];
  files:SourceFile[];active:number;name:string;mode:ImportMode;
  editors:EditorDraft[];histories:StoredHistory[];
};
type Detached={file:SourceFile;editors?:EditorDraft[];histories?:StoredHistory[]};
export type FunctionRename={kind:'refactor';target:FunctionTarget;to:string;histories?:StoredHistory[]};
type SourceEdit={kind:'source';at:number;path:string;expected:string;value:string;typing:boolean};
function validSource(edit:SourceEdit,count:number){
  return Number.isSafeInteger(edit.at)&&edit.at>=0&&edit.at<count&&
    typeof edit.path==='string'&&!!edit.path&&typeof edit.expected==='string'&&
    typeof edit.value==='string'&&typeof edit.typing==='boolean';
}
export type ProjectEdit=Batch
  | SourceEdit
  | FunctionRename
  | {kind:'insert';index:number;data:Detached}
  | {kind:'remove';index:number;focus?:number}
  | {kind:'rename';index:number;value:string}
  | {kind:'libraries';index:number;value?:string}
  | {kind:'entry';index:number}
  | {kind:'name';value:string}
  | {kind:'mode';value:ImportMode};

const labels={source:'edit attachment',refactor:'rename function',import:'import files',convert:'convert attachment',attachment:'add attachment',language:'switch language',
  insert:'add file',remove:'delete file',rename:'rename file',libraries:'change libraries',
  entry:'change build target',name:'rename project',mode:'change function linking'};
type Step={edit:ProjectEdit;label:string;time:number};
export const changesTabs=(edit:ProjectEdit)=>edit.kind==='refactor'||edit.kind==='insert'||edit.kind==='remove'||!!('blocks' in edit&&edit.blocks);

function transition(state:ProjectState,edit:ProjectEdit):{next:ProjectState;inverse:ProjectEdit}|undefined{
  const {files,active,editors,histories}=state;
  if('index' in edit){
    const min=edit.kind==='entry'?-1:0;
    const max=edit.kind==='insert'?files.length:files.length-1;
    if(!Number.isSafeInteger(edit.index)||edit.index<min||edit.index>max)throw Error('File is no longer available.');
  }
  switch(edit.kind){
    case 'source':{
      const other=state.other??[];
      const file=other[edit.at];
      if(!validSource(edit,other.length)||file.path!==edit.path||file.text!==edit.expected)
        throw Error('The attachment has changed since this edit.');
      if(file.text===edit.value)return;
      const updated=other.slice();
      updated[edit.at]={...file,text:edit.value};
      return {next:{...state,other:updated},inverse:{...edit,expected:edit.value,value:file.text}};
    }
    case 'refactor':{
      const updated=renameFunction(files,edit.target,edit.to);
      if(updated===files)return;
      const changed=(record:StoredHistory)=>updated[record.file]!==files[record.file];
      // Blockly snapshots contain the old names. Restore them only when
      // reversing this rename. ProgramCommands checks their inventory on load.
      const retained=histories.filter(h=>!changed(h));
      const restored=(edit.histories??[]).filter(changed);
      return {next:{...state,files:updated,histories:retained.concat(restored)},
        inverse:{kind:'refactor',target:{...edit.target,name:edit.to},to:edit.target.name,
          histories:histories.filter(changed)}};
    }
    case 'language':case 'convert':case 'import':case 'attachment':return applyBatch(state,edit);
    case 'name':case 'mode':{
      if(state[edit.kind]===edit.value)return;
      return {next:{...state,[edit.kind]:edit.value},inverse:edit.kind==='name'
        ?{kind:'name',value:state.name}:{kind:'mode',value:state.mode}};
    }
    case 'entry':{
      const index=files.findIndex(f=>f.entry);
      if(index===edit.index)return;
      const updated=files.map((file,i)=>i===edit.index||file.entry?{...file,entry:i===edit.index||undefined}:file);
      return {next:{...state,files:updated},inverse:{kind:'entry',index}};
    }
    case 'rename':case 'libraries':{
      const file=files[edit.index],key=edit.kind==='rename'?'name':'libs';
      if(file[key]===edit.value)return;
      const updated=files.slice();
      updated[edit.index]={...file,[key]:edit.value};
      return {next:{...state,files:updated},inverse:edit.kind==='rename'
        ?{...edit,value:file.name}:{...edit,value:file.libs}};
    }
    case 'remove':{
      if(files.length<=1)throw Error('Keep at least one file in this project.');
      const {index}=edit;
      const remove=<T extends {file:number}>(list:T[])=>list.filter(r=>r.file!==index)
        .map(r=>r.file>index?{...r,file:r.file-1}:r);
      const focus=active===index?(edit.focus??Math.max(0,index-1)):active-Number(active>index);
      const data={file:files[index],editors:editors.filter(r=>r.file===index),histories:histories.filter(r=>r.file===index)};
      return {next:{...state,active:Math.max(0,Math.min(focus,files.length-2)),files:files.filter((_,i)=>i!==index),
        editors:remove(editors),histories:remove(histories)},inverse:{kind:'insert',index,data}};
    }
    case 'insert':{
      const {index,data}=edit;
      const insert=<T extends {file:number}>(list:T[],restored:T[]=[])=>[
        ...list.map(r=>r.file>=index?{...r,file:r.file+1}:r),...restored.map(r=>({...r,file:index}))];
      const updated=files.slice();
      // A new selection made since deletion takes priority over a stale pin.
      const file=data.file.entry&&files.some(f=>f.entry)?{...data.file,entry:undefined}:data.file;
      updated.splice(index,0,file);
      return {next:{...state,active:index,files:updated,editors:insert(editors,data.editors),
        histories:insert(histories,data.histories)},inverse:{kind:'remove',index,focus:active}};
    }
  }
}

type ProjectLayout=Pick<ProjectState,'name'|'mode'|'files'|'language'|'other'>;
export type StoredProjectHistory={version:1;layout:string;past:string[];future:string[]};
const limit=4_000_000;
const maxSteps=50;
const encoded=new WeakMap<ProjectEdit,string>();
function layoutKey(state:ProjectLayout,legacy=false){
  // Separate block edits can legitimately change the program between actions.
  const base=[state.name,state.mode,state.files.map(f=>[f.name,f.libs,!!f.entry])];
  return JSON.stringify(legacy?base:[...base,state.language,state.other?.map(f=>f.path)]);
}

function validEdit(edit:ProjectEdit,count:number){
  if(!edit||typeof edit!=='object')return false;
  if('index' in edit&&(!Number.isSafeInteger(edit.index)||edit.index<0&&edit.kind!=='entry'))return false;
  switch(edit.kind){
    case 'refactor':{
      const t=edit.target;
      return !!t&&Number.isSafeInteger(t.file)&&t.file>=0&&t.file<count&&
        typeof t.block==='string'&&!!t.block&&typeof t.name==='string'&&/^[A-Za-z_]\w*$/.test(t.name)&&
        typeof edit.to==='string'&&/^[A-Za-z_]\w*$/.test(edit.to)&&t.name!==edit.to&&
        (edit.histories===undefined||Array.isArray(edit.histories)&&edit.histories.every(h=>
          Number.isSafeInteger(h.file)&&h.file>=0&&h.file<count&&typeof h.data==='string'&&typeof h.language==='string'));
    }
    case 'entry':return edit.index>=-1&&edit.index<count;
    case 'name':return typeof edit.value==='string';
    case 'mode':return edit.value==='copy'||edit.value==='import';
    case 'rename':return edit.index<count&&typeof edit.value==='string';
    case 'libraries':return edit.index<count&&(edit.value===undefined||typeof edit.value==='string');
    case 'remove':return count>1&&edit.index<count&&(edit.focus===undefined||
      Number.isSafeInteger(edit.focus)&&edit.focus>=0&&edit.focus<count-1);
    case 'insert':{
      if(!(edit.index<=count)||!edit.data)return false;
      const {file,editors,histories}=edit.data;
      validateFiles([file]);
      if(file.hasMain!==undefined&&typeof file.hasMain!=='boolean'||
        file.entry!==undefined&&typeof file.entry!=='boolean')return false;
      if(file.appliedSource&&(typeof file.appliedSource.text!=='string'||typeof file.appliedSource.path!=='string'))return false;
      return (editors===undefined||Array.isArray(editors)&&editors.every(d=>d&&d.file===edit.index&&
        typeof d.language==='string'&&typeof d.text==='string'&&Number.isSafeInteger(d.caret)))&&
        (histories===undefined||Array.isArray(histories)&&histories.every(h=>h&&h.file===edit.index&&
          typeof h.language==='string'&&typeof h.data==='string'));
    }
    default:return false;
  }
}

function decodeSteps(rows:string[],state:ProjectLayout,redo:boolean,legacy:boolean){
  let count=state.files.length,otherCount=state.other?.length??0;
  const steps:Step[]=[];
  for(let i=rows.length-1;i>=0;i--){
    const edit:ProjectEdit=JSON.parse(rows[i]);
    if(edit.kind==='import'||edit.kind==='convert'||edit.kind==='language'||edit.kind==='attachment'){
      if(legacy)throw Error('Missing project layout.');
      validateBatch(edit,count,otherCount);
      if(edit.blocks)count+=edit.blocks.add.length-edit.blocks.drop;
      if(edit.attachments)otherCount+=edit.attachments.add.length-edit.attachments.drop;
    }else if(edit.kind==='source'){
      if(legacy||!validSource(edit,otherCount)||edit.expected===edit.value)throw Error('Invalid attachment edit.');
    }else if(!validEdit(edit,count))throw Error('Invalid project history action.');
    if(edit.kind==='insert')count++;
    if(edit.kind==='remove')count--;
    // Past contains inverse actions. Future contains forward actions.
    const kind=redo?edit.kind:edit.kind==='insert'?'remove':edit.kind==='remove'?'insert':edit.kind;
    steps.push({edit,label:labels[kind],time:-Infinity});
  }
  return steps.reverse();
}

// The inverse is computed at replay time. Redoing an addition therefore
// restores the contents at removal, including edits made since creation.
export class ProjectHistory {
  private past:Step[]=[];
  private future:Step[]=[];
  snapshot(state:ProjectLayout):StoredProjectHistory|undefined{
    if(!this.past.length&&!this.future.length)return;
    try{
      const layout=layoutKey(state);
      let remaining=limit-layout.length;
      // Keep contiguous suffixes only. Skipping a deletion in the middle
      // would make all earlier file indices unsafe.
      const pack=(stack:Step[])=>{
        const rows:string[]=[];
        for(let i=stack.length-1;i>=0;i--){
          const {edit}=stack[i];
          let data=encoded.get(edit)??JSON.stringify(edit);
          if(data.length<=remaining)encoded.set(edit,data);
          else if(edit.kind==='refactor'){
            // The rename can replay independently of old layout snapshots.
            data=JSON.stringify({...edit,histories:undefined});
          }
          if(data.length>remaining)break;
          remaining-=data.length;
          rows.push(data);
        }
        return rows.reverse();
      };
      const past=pack(this.past),future=pack(this.future);
      if(past.length||future.length)return {version:1,layout,past,future};
    }catch(error){console.warn('Skipped project history checkpoint',error);}
  }
  restore(state:ProjectLayout,record?:StoredProjectHistory){
    this.clear();
    if(!record)return;
    try{
      const {past,future,layout}=record;
      if(record.version!==1||!Array.isArray(past)||!Array.isArray(future)||
        past.length+future.length>maxSteps||typeof layout!=='string'||layout.length>limit)return;
      const legacy=layout!==layoutKey(state);
      if(legacy&&layout!==layoutKey(state,true))return;
      let size=layout.length;
      for(const row of [...past,...future]){
        if(typeof row!=='string'||(size+=row.length)>limit)return;
      }
      const undo=decodeSteps(past,state,false,legacy);
      const redo=decodeSteps(future,state,true,legacy);
      this.past=undo;
      this.future=redo;
    }catch{this.clear();}
  }
  clear(){this.past=[];this.future=[];}
  // Entry creation has its own Blockly undo step. Earlier project actions
  // must not reapply a superseded target over that file-local choice.
  forgetTarget(){
    this.past=this.past.filter(step=>step.edit.kind!=='entry');
    this.future=this.future.filter(step=>step.edit.kind!=='entry');
  }
  branch(){this.future=[];}
  private stack(redo:boolean){return redo?this.future:this.past;}
  peek(redo=false){const stack=this.stack(redo);return stack[stack.length-1];}
  perform(state:ProjectState,edit:ProjectEdit,time=Date.now(),prepare?:(next:ProjectState)=>void){
    const result=transition(state,edit);
    if(!result)return;
    prepare?.(result.next);
    const last=this.peek();
    const merge=last&&!this.future.length&&time>=last.time&&time-last.time<750&&
      (edit.kind==='name'||edit.kind==='rename'||edit.kind==='libraries')&&last.edit.kind===edit.kind&&
      (!('index' in edit)||('index' in last.edit&&last.edit.index===edit.index));
    if(last&&!this.future.length&&time>=last.time&&time-last.time<750&&
       edit.kind==='source'&&edit.typing&&last.edit.kind==='source'&&last.edit.typing&&
       last.edit.at===edit.at&&last.edit.path===edit.path&&last.edit.expected===edit.expected){
      // Replace the action so cached journal serialization cannot retain an old value.
      if(last.edit.value===edit.value)this.past.pop();
      else {last.edit={...last.edit,expected:edit.value};last.time=time;}
    }else if(merge)last.time=time;
    else this.past.push({edit:result.inverse,time,label:labels[edit.kind]});
    if(this.past.length>maxSteps)this.past.shift();
    this.future=[];
    return result.next;
  }
  replay(state:ProjectState,redo=false,prepare?:(next:ProjectState)=>void){
    const step=this.peek(redo);
    if(!step)return;
    const action=step.edit;
    if(action.kind==='source'&&state.regions?.some(d=>d.index===action.at))
      throw Error('Apply or cancel the pending region edit in '+action.path+' first.');
    const result=transition(state,step.edit);
    if(!result)throw Error('The project setting has changed since this action.');
    prepare?.(result.next);
    this.stack(redo).pop();
    this.stack(!redo).push({...step,edit:result.inverse,time:-Infinity});
    return result.next;
  }
}
