import type { SourceFile, ImportMode } from '../languages/project';
import type { ForeignFile } from '../languages/importProject';

export interface Draft {
  journal?:import('./projectHistory').StoredProjectHistory;
  histories?:import('../components/blockly/programCommands').StoredHistory[];
  regions?:import('./editorDrafts').RegionDraft[];
  editors?:import('./editorDrafts').EditorDraft[];
  active: number; files: SourceFile[]; other: ForeignFile[];
  language: string; mode: ImportMode; name: string;
}
let database: Promise<IDBDatabase> | undefined;


function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('graft-drafts', 1);
    request.onupgradeneeded = () => {
      for (const store of ['files', 'other', 'meta']) request.result.createObjectStore(store);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Draft database blocked'));
  });
}

const primary='current';
const summaryPrefix='summary:';
export type DraftSummary={slot:string;name:string;updated:number;revision:number};
const rows=(slot:string,start=0)=>slot===primary
  ?IDBKeyRange.bound(start,Infinity)
  :IDBKeyRange.bound([slot,start],[slot,Infinity]);
const row=(slot:string,index:number)=>slot===primary?index:[slot,index];

export async function listDrafts():Promise<DraftSummary[]>{
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('meta');
    const all=tx.objectStore('meta').getAll(IDBKeyRange.bound(summaryPrefix,summaryPrefix+'\uffff'));
    tx.oncomplete=()=>resolve(all.result.sort((a,b)=>b.updated-a.updated));
    tx.onabort=()=>reject(tx.error);
  });
}

// Each window owns its baseline. A revision comparison and all row writes
// share one transaction so a stale window can never patch another's files.
export class DraftSession {
  private previous?:Draft;
  private revision=0;
  private pending=Promise.resolve();
  private key:string;
  constructor(slot=primary){this.key=slot;}
  get slot(){return this.key;}

  async restore(previous=false):Promise<Draft|undefined>{
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['files','other','meta']);
      const meta=tx.objectStore('meta').get(this.key);
      const undo=previous?tx.objectStore('meta').get('undo:'+this.key):undefined;
      const summary=tx.objectStore('meta').get(summaryPrefix+this.key);
      const files=tx.objectStore('files').getAll(rows(this.key));
      const other=tx.objectStore('other').getAll(rows(this.key));
      tx.onabort=()=>reject(tx.error);
      tx.oncomplete=()=>{
        if(!meta.result||!files.result[meta.result.active])return resolve(undefined);
        if(previous){
          const delta=undo?.result;
          if(!delta||delta.revision!==summary.result?.revision)return resolve(undefined);
          const old={...delta.meta,files:files.result,other:other.result};
          for(const key of ['files','other']){
            old[key].length=delta[key].length;
            for(const [i,value] of delta[key].changed)old[key][i]=value;
          }
          return resolve(old);
        }
        this.revision=summary.result?.revision??0;
        this.previous={...meta.result,files:files.result,other:other.result};
        resolve(this.previous);
      };
    });
  }

  private omittedHistory=false;
  get historySkipped(){return this.omittedHistory;}
  save(draft:Draft){
    const result=this.pending.then(async()=>{
      try{
        await this.write(draft);
        this.omittedHistory=false;
      }catch(error){
        // Only retry quota failures. Keep the same baseline and repeat the
        // revision comparison inside the new transaction before writing.
        if(!(draft.journal||draft.histories?.length)||!(error instanceof DOMException)||
          error.name!=='QuotaExceededError')throw error;
        await this.write({...draft,journal:undefined,histories:undefined});
        this.omittedHistory=true;
      }
    });
    this.pending=result.catch(()=>{this.previous=undefined;});
    return result;
  }

  private async write(draft:Draft){
    const db=await open();
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['files','other','meta'],'readwrite');
      const meta=tx.objectStore('meta');
      let slot=this.key;
      let revision=this.revision+1;
      tx.oncomplete=()=>{
        this.key=slot;
        this.revision=revision;
        this.previous=draft;
        resolve();
      };
      tx.onabort=()=>reject(tx.error);
      const latest=meta.get(summaryPrefix+slot);
      const existing=meta.getKey(slot);
      existing.onsuccess=()=>{
        try{
          let baseline=this.previous;
          if((latest.result?.revision??0)!==this.revision||
             (!this.revision&&!baseline&&existing.result!==undefined)){
            slot='window-'+crypto.randomUUID();
            baseline=undefined;
            revision=1;
          }
          // Keep only changed old rows. The revision and inverse delta commit atomically.
          if(baseline){
            const {files,other,journal,histories,...prior}=baseline;
            const diff=(old:unknown[],next:unknown[])=>{
              const changed:[number,unknown][]=[];
              if(old!==next)old.forEach((value,i)=>{if(value!==next[i])changed.push([i,value]);});
              return {length:old.length,changed};
            };
            meta.put({revision,meta:prior,files:diff(files,draft.files),other:diff(other,draft.other)},'undo:'+slot);
          }
          for(const key of ['files','other'] as const){
            if(baseline?.[key]===draft[key])continue;
            const store=tx.objectStore(key);
            if(!baseline)store.delete(rows(slot));
            draft[key].forEach((file,i)=>{
              if(baseline?.[key][i]!==file)store.put(file,row(slot,i));
            });
            if(baseline&&baseline[key].length>draft[key].length)store.delete(rows(slot,draft[key].length));
          }
          const {name,active,language,mode,editors,regions,histories,journal}=draft;
          meta.put({name,active,language,mode,editors,regions,histories,journal},slot);
          meta.put({slot,name,updated:Date.now(),revision},summaryPrefix+slot);
        }catch(error){tx.abort();reject(error);}
      };
    });
  }
}

const preference='graft-window-draft';
function preferred(){
  try{return sessionStorage.getItem(preference)??primary;}catch{return primary;}
}
let session=new DraftSession(preferred());
export function draftSlot(){return session.slot;}
export async function restoreDraft(){
  const draft=await session.restore();
  if(!draft&&session.slot!==primary){
    session=new DraftSession();
    return session.restore();
  }
  return draft;
}
export function draftOwner(){return session;}
export async function saveDraft(draft:Draft,owner=session){
  await owner.save(draft);
  if(owner===session){
    try{sessionStorage.setItem(preference,owner.slot);}catch{/* File menu still lists copies. */}
  }
}
export async function switchDraft(slot:string){
  const next=new DraftSession(slot);
  const draft=await next.restore();
  if(!draft)throw Error('This window draft is unavailable.');
  session=next;
  return draft;
}

// Reuse unchanged file snapshots, ignoring volatile Blockly identifiers.
const snapshots = new WeakMap<object, string>();
function stable(file: object) {
  let value = snapshots.get(file);
  if (value === undefined) {
    value = JSON.stringify(file, (k, v) => k === 'id' ? undefined : v);
    snapshots.set(file, value);
  }
  return value;
}
export function snapshotOf(draft: Draft) {
  return [JSON.stringify([draft.name, draft.language, draft.mode, draft.active, draft.files.length]),
    ...draft.files.map(stable), ...draft.other.map(stable)];
}
export function sameSnapshot(a: string[], b: string[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
