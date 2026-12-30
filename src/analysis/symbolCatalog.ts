import type {Stmt} from '../types';
import {occurrences} from './symbols';

export type SymbolHit=ReturnType<typeof occurrences>[number]&{file:number};
export type SymbolBatch={file:number;program:Stmt[];append?:boolean};
export type SymbolRequest=
  | {kind:'index';size:number;batch:SymbolBatch[]}
  | {kind:'search';query:string;page:number};
export type SymbolResult={count:number;hits:SymbolHit[]};
export const pageSize=40;

// Only the worker retains the postings. The reverse index permits removing a
// file without visiting unrelated names or retaining its source and AST.
export class SymbolCatalog{
  private names=new Map<string,Map<number,SymbolHit[]>>();
  private keys=new Map<number,Set<string>>();
  private size=0;
  private count=0;

  private remove(file:number){
    const keys=this.keys.get(file);
    if(!keys)return;
    for(const name of keys){
      const bucket=this.names.get(name)!;
      this.count-=bucket.get(file)!.length;
      bucket.delete(file);
      if(!bucket.size)this.names.delete(name);
    }
    this.keys.delete(file);
  }

  handle(request:SymbolRequest):SymbolResult{
    if(request.kind==='index'){
      for(let file=request.size;file<this.size;file++)this.remove(file);
      this.size=request.size;
      for(const {file,program,append} of request.batch){
        if(!append)this.remove(file);
        let keys=this.keys.get(file);
        if(!keys)this.keys.set(file,keys=new Set());
        for(const site of occurrences(program)){
          let bucket=this.names.get(site.symbol);
          if(!bucket)this.names.set(site.symbol,bucket=new Map());
          let list=bucket.get(file);
          if(!list){
            bucket.set(file,list=[]);
            keys.add(site.symbol);
          }
          list.push({...site,file});
          this.count++;
        }
      }
      return {count:this.count,hits:[]};
    }
    const {query,page}=request;
    const hits:SymbolHit[]=[];
    let skip=page*pageSize;
    const exact=query.startsWith('=');
    const letters=query.toLowerCase().replace(/\s/g,'');
    const matches=(name:string)=>{
      if(!letters)return true;
      const text=name.toLowerCase();
      let at=0;
      for(const c of letters){
        at=text.indexOf(c,at);
        if(at<0)return false;
        at++;
      }
      return true;
    };
    const candidates=exact?[query.slice(1)]:this.names.keys();
    for(const name of candidates){
      if(!exact&&!matches(name))continue;
      const bucket=this.names.get(name);
      if(!bucket)continue;
      for(const list of bucket.values()){
        if(skip>=list.length){skip-=list.length;continue;}
        for(let i=skip;i<list.length;i++){
          hits.push(list[i]);
          if(hits.length>pageSize)return {count:this.count,hits};
        }
        skip=0;
      }
    }
    return {count:this.count,hits};
  }
}
