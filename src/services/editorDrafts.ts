import type {Region} from '../languages/regions';

export type RegionDraft=Readonly<{index:number;path:string;region:Region;original:string;text:string;caret:number}>;
type Attachment={path:string;text:string};
export type EditorDraft=Readonly<{file:number;language:string;text:string;caret:number}>;

// File indices belong to a single workspace. Renaming a file keeps its drafts.
// Changes notify persistence immediately, while React observes only the count.
export class EditorDrafts {
  private entries=new Map<string,EditorDraft>();
  private listeners=new Set<()=>void>();

  private regions=new Map<number,RegionDraft>();
  constructor(records?:EditorDraft[],count=0,regions?:RegionDraft[],files:Attachment[]=[]){
    if(Array.isArray(regions))for(const draft of regions){
      const file=files[draft?.index];
      const range=draft?.region;
      if(!file||!Number.isSafeInteger(draft.index)||file.path!==draft.path||!range||
        !Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||
        range.start<0||range.end<range.start||range.end>file.text.length||
        file.text.slice(range.start,range.end)!==draft.original||typeof draft.text!=='string')continue;
      this.editRegion(draft.index,file,range,draft.text,draft.caret);
    }
    if(!Array.isArray(records))return;
    for(const r of records){
      if(!r||!Number.isSafeInteger(r.file)||r.file<0||r.file>=count||
         typeof r.language!=='string'||!r.language||typeof r.text!=='string')continue;
      this.edit(r.file,r.language,r.text,r.caret);
    }
  }

  subscribe=(listener:()=>void)=>{
    this.listeners.add(listener);
    return ()=>{this.listeners.delete(listener);};
  };
  size=()=>this.entries.size+this.regions.size;
  codeCount(){return this.entries.size;}
  regionSnapshot(){return Array.from(this.regions.values());}
  region(index:number){return this.regions.get(index);}
  editRegion(index:number,file:Attachment,region:Region,text:string|null,caret=0){
    const original=file.text.slice(region.start,region.end);
    if(text===null||text===original.replace(/\r\n?/g,'\n')){
      if(!this.regions.delete(index))return;
    }else{
      const pos=Number.isSafeInteger(caret)?Math.max(0,Math.min(text.length,caret)):0;
      this.regions.set(index,{index,path:file.path,region,original,text,caret:pos});
    }
    this.notify();
  }
  removeAttachment(index:number){
    const previous=this.regionSnapshot();
    this.regions.clear();
    for(const draft of previous){
      if(draft.index===index)continue;
      const next=draft.index>index?draft.index-1:draft.index;
      this.regions.set(next,{...draft,index:next});
    }
    this.notify();
  }
  snapshot(){return Array.from(this.entries.values());}
  get(file:number,language:string){return this.entries.get(file+'/'+language);}
  private notify(){for(const listener of this.listeners)listener();}

  edit(file:number,language:string,text:string|null,caret=0){
    const key=file+'/'+language;
    if(text===null){
      if(!this.entries.delete(key))return;
    }else{
      const pos=Number.isSafeInteger(caret)?Math.max(0,Math.min(text.length,caret)):0;
      this.entries.set(key,{file,language,text,caret:pos});
    }
    this.notify();
  }

  removeFile(index:number){
    const remaining=this.snapshot().filter(d=>d.file!==index).map(d=>
      d.file>index?{...d,file:d.file-1}:d);
    this.entries.clear();
    for(const draft of remaining)this.entries.set(draft.file+'/'+draft.language,draft);
    this.notify();
  }
}

// One bounded delay from the first edit, even while typing continuously.
export function scheduleDraftWrites(store:EditorDrafts,write:()=>void){
  let timer:number|undefined;
  const cancel=()=>{window.clearTimeout(timer);timer=undefined;};
  const flush=()=>{cancel();write();};
  const schedule=()=>{timer??=window.setTimeout(flush,250);};
  const hide=()=>{if(document.visibilityState==='hidden')flush();};
  const unsubscribe=store.subscribe(schedule);
  schedule();
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',hide);
  return ()=>{
    unsubscribe();cancel();
    window.removeEventListener('pagehide',flush);
    document.removeEventListener('visibilitychange',hide);
  };
}
