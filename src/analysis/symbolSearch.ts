import type {SourceFile} from '../languages/project';
import {SymbolCatalog,type SymbolBatch,type SymbolRequest,type SymbolResult} from './symbolCatalog';

export const indexBudget={files:32,statements:4096,idleMs:60000};
type Job={files:SourceFile[];query:string;page:number;progress?:(done:number)=>void;
  resolve:(result:SymbolResult|undefined)=>void;reject:(error:unknown)=>void};

// One acknowledged request at a time. Typing ahead replaces the waiting
// query without discarding the part of the project already indexed.
export class SymbolSearch{
  private worker?:Worker;
  private fallback?:SymbolCatalog;
  private indexed:Array<SourceFile['program']|undefined>=[];
  private synced?:SourceFile[];
  private job?:Job;
  private running=false;
  private expiry?:ReturnType<typeof setTimeout>;
  private interrupt?:()=>void;
  private sent=0;
  private peak=0;
  get usage(){
    return {worker:!!this.worker,batches:this.sent,peakStatements:this.peak};
  }

  search(files:SourceFile[],query:string,page=0,progress?:Job['progress']){
    clearTimeout(this.expiry);
    this.job?.resolve(undefined);
    return new Promise<SymbolResult|undefined>((resolve,reject)=>{
      this.job={files,query,page,progress,resolve,reject};
      if(!this.running)void this.run();
    });
  }

  cancel(){
    this.job?.resolve(undefined);
    this.job=undefined;
    clearTimeout(this.expiry);
    this.expiry=setTimeout(()=>this.dispose(),indexBudget.idleMs);
  }

  dispose(){
    clearTimeout(this.expiry);
    this.job?.resolve(undefined);
    this.job=undefined;
    this.interrupt?.();
    this.reset();
  }

  private reset(){
    this.worker?.terminate();
    this.worker=undefined;
    this.fallback=undefined;
    this.indexed=[];
    this.synced=undefined;
  }

  private async send(message:SymbolRequest):Promise<SymbolResult>{
    if(message.kind==='index'){
      this.sent++;
      this.peak=Math.max(this.peak,message.batch.reduce((sum,item)=>sum+item.program.length,0));
    }
    if(!this.worker&&!this.fallback){
      if(typeof Worker==='undefined')this.fallback=new SymbolCatalog();
      else this.worker=new Worker(new URL('./symbol.worker.ts',import.meta.url),{type:'module'});
    }
    const fallback=this.fallback;
    if(fallback){
      await new Promise(resolve=>setTimeout(resolve,0));
      if(fallback!==this.fallback)throw Error('Index closed');
      return fallback.handle(message);
    }
    const worker=this.worker!;
    try{
      return await new Promise<SymbolResult>((resolve,reject)=>{
        this.interrupt=()=>reject(Error('Index closed'));
        worker.onmessage=event=>resolve(event.data);
        worker.onerror=worker.onmessageerror=()=>reject(Error('Symbol worker unavailable'));
        worker.postMessage(message);
      });
    }finally{
      worker.onmessage=worker.onmessageerror=worker.onerror=null;
      this.interrupt=undefined;
    }
  }

  private async sync(files:SourceFile[]){
    if(files===this.synced)return;
    this.synced=undefined;
    let file=0,offset=0;
    const shrink=files.length<this.indexed.length;
    this.indexed.length=files.length;
    do{
      const batch:SymbolBatch[]=[];
      const completed:number[]=[];
      let room=indexBudget.statements;
      while(file<files.length&&batch.length<indexBudget.files&&room>0){
        const program=files[file].program;
        if(!offset&&this.indexed[file]===program){file++;continue;}
        const chunk=program.slice(offset,offset+room);
        batch.push({file,program:chunk,append:offset>0});
        this.indexed[file]=undefined;
        room-=chunk.length;
        offset+=chunk.length;
        if(offset===program.length){completed.push(file++);offset=0;}
      }
      if(batch.length||shrink)await this.send({kind:'index',size:files.length,batch});
      for(const i of completed)this.indexed[i]=files[i].program;
      if(this.job?.files!==files)return;
      this.job.progress?.(file);
    }while(file<files.length);
    this.synced=files;
  }

  private async run(){
    this.running=true;
    try{
      while(this.job){
        const job=this.job;
        try{
          await this.sync(job.files);
          if(this.job!==job)continue;
          const result=await this.send({kind:'search',query:job.query,page:job.page});
          if(this.job===job){this.job=undefined;job.resolve(result);}
        }catch(error){
          const retry=!this.fallback;
          this.reset();
          if(retry&&this.job){this.fallback=new SymbolCatalog();continue;}
          if(this.job===job){this.job=undefined;job.reject(error);}
        }
      }
    }finally{this.running=false;}
  }
}
