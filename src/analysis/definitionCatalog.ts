import {applyNamedImports,projectHeaders,type SymbolTable,type Definition,visibleSymbols,declarations,type Declaration} from '../languages/projectSymbols';
import type {Stmt} from '../types';

export type IndexMessage=
  | {kind:'update';revision:number;changes:{id:number;program:Stmt[]}[]}
  | {kind:'finish';revision:number;files:{id:number;path:string;original:boolean}[];other:{path:string}[];active?:number;source?:string;language?:string;imports?:[number,string[]][]};

// Keep declaration records only. File order and paths belong to the latest snapshot.
export class DefinitionCatalog{
  private records=new Map<number,Declaration[]>();
  private slots:{id:number;path:string;defs:Definition[]}[]=[];
  private names=new Map<string,Definition[]>();
  private members=new Map<string,Definition[]>();

  // Drop stale postings before reusing a file position. Invalidation visits
  // only the keys of changed slots, including their former namespace owners.
  private update(files:Extract<IndexMessage,{kind:'finish'}>['files'],other:{path:string}[]):SymbolTable{
    const changed=new Set<number>();
    const names=new Set<string>(),members=new Set<string>();
    for(let i=0;i<Math.max(files.length,this.slots.length);i++){
      const old=this.slots[i],next=files[i];
      if(old&&next&&old.id===next.id&&old.path===next.path)continue;
      changed.add(i);
      for(const d of old?.defs??[]){
        names.add(d.scope+d.name);
        if(d.scope)members.add(d.scope);
      }
    }
    const prune=(map:Map<string,Definition[]>,keys:Set<string>)=>{
      for(const key of keys){
        const kept=map.get(key)!.filter(d=>!changed.has(d.file));
        if(kept.length)map.set(key,kept);else map.delete(key);
      }
    };
    prune(this.names,names);
    prune(this.members,members);
    this.slots.length=files.length;
    const add=(map:Map<string,Definition[]>,keys:Set<string>,key:string,d:Definition)=>{
      keys.add(key);
      const rows=map.get(key);
      if(rows)rows.push(d);else map.set(key,[d]);
    };
    for(const file of changed){
      if(file>=files.length)continue;
      const {id,path}=files[file];
      const defs=this.records.get(id)!.map(d=>({...d,file,path}));
      this.slots[file]={id,path,defs};
      for(const d of defs){
        add(this.names,names,d.scope+d.name,d);
        if(d.scope)add(this.members,members,d.scope,d);
      }
    }
    for(const key of names)this.names.get(key)?.sort((a,b)=>a.file-b.file);
    for(const key of members)this.members.get(key)?.sort((a,b)=>a.file-b.file);
    const paths=files.filter(f=>f.original).map(f=>f.path).concat(other.map(f=>f.path));
    return {names:this.names,members:this.members,headers:projectHeaders(paths.map(p=>p.replace(/\\/g,'/')))};
  }

  handle(message:IndexMessage){
    const {revision}=message;
    if(message.kind==='update'){
      for(const {id,program} of message.changes)this.records.set(id,declarations(program));
      return {revision};
    }
    const live=new Set(message.files.map(f=>f.id));
    for(const id of this.records.keys())if(!live.has(id))this.records.delete(id);
    const files=message.files;
    for(const file of files)if(!this.records.has(file.id))throw new Error('Missing declaration batch');
    const table=this.update(files,message.other);
    if(message.active!==undefined){
      visibleSymbols(table,message.active,message.imports??[]);
      applyNamedImports(table,files.map(file=>file.path),message.active,message.source??'',message.language??'');
    }
    return {revision,table};
  }
}
