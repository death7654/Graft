import type { LanguageConfigJSON } from '../types';
import { importInBatches,type Imported,type Picked } from './importProject';

export type ImportJob={files:Picked[];languages:LanguageConfigJSON[];preferred?:string};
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
      finish(true);
      resolve(data.result);
    };
    try {worker.postMessage({files,languages,preferred:prefer?.id} satisfies ImportJob);}
    catch {retry();}
  });
}
