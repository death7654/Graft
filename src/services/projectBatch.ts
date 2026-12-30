import type {SourceFile} from '../languages/project';
import type {ForeignFile} from '../languages/importProject';
import type {EditorDraft,RegionDraft} from './editorDrafts';
import type {StoredHistory} from '../components/blockly/programCommands';
import type {ProjectState} from './projectHistory';
import {validateFiles} from './validateProject';
import {validPath} from './archive';

type Slice<T>={at:number;drop:number;add:T[]};
export type Batch={
  kind:'import'|'convert'|'attachment'|'language';
  blocks?:Slice<SourceFile>&{editors?:EditorDraft[];histories?:StoredHistory[];focus?:number};
  attachments?:Slice<ForeignFile>&{regions?:RegionDraft[]};
  language?:string;
  // Only the common files change entry policy. Inserted files carry their own flags.
  mains?:Array<boolean|null>;
};

function validRange<T>(range:Slice<T>,count:number){
  return Number.isSafeInteger(range.at)&&range.at>=0&&Number.isSafeInteger(range.drop)&&
    range.drop>=0&&range.at+range.drop<=count&&Array.isArray(range.add);
}
export function validateBatch(edit:Batch,count:number,otherCount:number){
  const {blocks:b,attachments:a,language,mains}=edit;
  if(!b&&!a&&!language)throw Error('Empty project operation.');
  if(edit.kind==='language'&&(!language||b||a))throw Error('Invalid language operation.');
  if(edit.kind==='attachment'&&(!a||b||language))throw Error('Invalid attachment operation.');
  if(edit.kind==='convert'&&(!a||!b||a.drop!==b.add.length||b.drop!==a.add.length||a.drop+b.drop!==1))
    throw Error('A conversion requires exactly one source and one destination.');
  if(language!==undefined&&(typeof language!=='string'||!language))throw Error('Invalid language.');
  if(b){
    if(!validRange(b,count)||count-b.drop+b.add.length<1)throw Error('Invalid file range.');
    if(b.add.length)validateFiles(b.add);
    if(b.focus!==undefined&&(!Number.isSafeInteger(b.focus)||b.focus<0||b.focus>=count-b.drop+b.add.length))
      throw Error('Invalid active file.');
    const inside=(n:number)=>Number.isSafeInteger(n)&&n>=b.at&&n<b.at+b.add.length;
    if(b.editors?.some(d=>!inside(d.file)||typeof d.text!=='string'||typeof d.language!=='string'||!Number.isSafeInteger(d.caret))||
       b.histories?.some(h=>!inside(h.file)||typeof h.data!=='string'||typeof h.language!=='string'))
      throw Error('Invalid restored file metadata.');
  }
  if(a){
    if(!validRange(a,otherCount)||a.add.some(f=>typeof f.path!=='string'||!validPath(f.path)||
      typeof f.text!=='string'||typeof f.reason!=='string'))throw Error('Invalid attachment range.');
    if(a.regions?.some(d=>!Number.isSafeInteger(d.index)||d.index<a.at||d.index>=a.at+a.add.length||
      d.path!==a.add[d.index-a.at].path||typeof d.text!=='string'||!d.region))
      throw Error('Invalid attachment draft.');
  }
  if(mains!==undefined&&(!language||!Array.isArray(mains)||mains.length!==count-(b?.drop??0)||
    mains.some(v=>v!==null&&typeof v!=='boolean')))throw Error('Invalid entry point flags.');
}

function splice<T>(items:T[],range:Slice<T>){
  const {at,drop,add}=range;
  return items.slice(0,at).concat(add,items.slice(at+drop));
}

// Reindex in one pass regardless of how many files the import contains.
function reindex<T>(items:T[],range:Slice<unknown>,added:T[]|undefined,
  index:(item:T)=>number,move:(item:T,n:number)=>T){
  const keep:T[]=[],removed:T[]=[];
  const {at,drop,add}=range;
  for(const item of items){
    const n=index(item);
    if(n<at)keep.push(item);
    else if(n<at+drop)removed.push(item);
    else keep.push(move(item,n+add.length-drop));
  }
  return {next:keep.concat(added??[]),removed};
}

export function applyBatch(state:ProjectState,edit:Batch){
  const {blocks:b,attachments:a,language,mains}=edit;
  const other=state.other??[];
  validateBatch(edit,state.files.length,other.length);
  const next={...state};
  const inverse:Batch={kind:edit.kind};
  if(language){
    if(!state.language)throw Error('No current language.');
    inverse.language=state.language;
    next.language=language;
  }
  if(b){
    if(b.add.length){
      const names=new Set(state.files.filter((_,i)=>i<b.at||i>=b.at+b.drop).map(f=>f.name.toLowerCase()));
      if(b.add.some(f=>names.has(f.name.toLowerCase())))throw Error('A file with this name already exists.');
    }
    const editors=reindex(state.editors,b,b.editors,d=>d.file,(d,file)=>({...d,file}));
    const histories=reindex(state.histories,b,b.histories,d=>d.file,(d,file)=>({...d,file}));
    next.files=splice(state.files,b);
    next.active=b.focus??Math.min(b.at,next.files.length-1);
    next.editors=editors.next;
    next.histories=histories.next;
    inverse.blocks={at:b.at,drop:b.add.length,add:state.files.slice(b.at,b.at+b.drop),
      editors:editors.removed,histories:histories.removed,focus:state.active};
  }
  if(a){
    const paths=new Set(other.filter((_,i)=>i<a.at||i>=a.at+a.drop).map(f=>f.path.toLowerCase()));
    for(const file of a.add){
      const path=file.path.toLowerCase();
      if(paths.has(path))throw Error('A text attachment with this path already exists.');
      paths.add(path);
    }
    const regions=reindex(state.regions??[],a,a.regions,d=>d.index,(d,index)=>({...d,index}));
    next.regions=regions.next;
    next.other=splice(other,a);
    inverse.attachments={at:a.at,drop:a.add.length,add:other.slice(a.at,a.at+a.drop),regions:regions.removed};
  }
  if(mains){
    const old:Array<boolean|null>=[];
    next.files=next.files.map((file,index)=>{
      if(b&&index>=b.at&&index<b.at+b.add.length)return file;
      const hasMain=mains[old.length]??undefined;
      old.push(file.hasMain??null);
      return file.hasMain===hasMain?file:{...file,hasMain};
    });
    inverse.mains=old;
  }
  return {next,inverse};
}
