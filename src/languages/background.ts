import type { LanguageConfigJSON } from '../types';
import { importInBatches,type Imported,type Picked } from './importProject';

export type ImportJob={kind:'begin';languages:LanguageConfigJSON[];preferred?:string}
  |{kind:'files';files:Picked[];last:boolean}|{kind:'next'};
export const importBudget={files:64,characters:256_000};
let idle:Worker|undefined;
let expiry:ReturnType<typeof setTimeout>|undefined;

// Never queue an import behind a stale one. An aborted parse terminates its WASM instance.
export async function importBackground(files:Picked[],languages:LanguageConfigJSON[],prefer?:LanguageConfigJSON,
  signal?:AbortSignal,progress?:(count:number)=>void):Promise<Imported|null> {
  if(signal?.aborted) return null;
  const fallback=()=>importInBatches(files,languages,prefer,signal,progress);
  if(typeof Worker==='undefined'||(files.length<8&&files.every(f=>f.text.length<32000))) return fallback();
  let worker:Worker;
  try {
    worker=idle??new Worker(new URL('./import.worker.ts',import.meta.url),{type:'module'});
    idle=undefined;
    clearTimeout(expiry);
  } catch {return fallback();}
  return new Promise((resolve,reject)=>{
    let done=false;
    let cursor=0;
    let result:Imported|null=null;
    function send(message:ImportJob){
      try{worker.postMessage(message);}catch{retry();}
    }
    function finish(reuse=false) {
      done=true;
      signal?.removeEventListener('abort',cancel);
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      if(!reuse) {worker.terminate();return;}
      idle?.terminate();
      clearTimeout(expiry);
      idle=worker;
      expiry=setTimeout(()=>{worker.terminate();if(idle===worker) idle=undefined;},60000);
    }
    function cancel() {if(!done){finish();resolve(null);}}
    function retry() {if(!done){finish();resolve(fallback());}}
    signal?.addEventListener('abort',cancel,{once:true});
    worker.onerror=retry;
    worker.onmessageerror=retry;
    worker.onmessage=({data})=>{
      if(done) return;
      if(typeof data.count==='number') {progress?.(data.count);return;}
      if(data.error) {finish();reject(Error(data.error));return;}
      if(data.ready){
        const start=cursor;
        let chars=0;
        while(cursor<files.length&&cursor-start<importBudget.files){
          const length=files[cursor].text.length;
          if(cursor>start&&chars+length>importBudget.characters)break;
          chars+=length;
          cursor++;
        }
        send({kind:'files',files:files.slice(start,cursor),last:cursor===files.length});
        return;
      }
      if(data.chunk){
        const part:Imported=data.chunk;
        if(!result)result=part;
        else{
          result.files.push(...part.files);
          result.other.push(...part.other);
          result.reports.push(...part.reports);
          result.references.push(...part.references);
        }
        send({kind:'next'});
        return;
      }
      if(!data.done){retry();return;}
      finish(true);
      resolve(result);
    };
    send({kind:'begin',languages,preferred:prefer?.id});
  });
}
