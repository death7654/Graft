import {useEffect,useRef,useState} from 'react';
import type {SourceFile} from '../languages/project';
import {applyNamedImports,projectSymbols,visibleSymbols,type SymbolTable} from '../languages/projectSymbols';
import type {IndexMessage} from './definitionCatalog';

type Extra=ReadonlyArray<{path:string}>;
type Snapshot={files:SourceFile[];other:Extra;table?:SymbolTable;status:string};
type Session={worker:Worker;known:Set<number>};
const ids=new WeakMap<SourceFile['program'],number>();
let nextId=0;
function programId(program:SourceFile['program']){
  const id=ids.get(program)??++nextId;
  ids.set(program,id);
  return id;
}

export function useProjectSymbols(files:SourceFile[],other:Extra,language:string,graph:ReturnType<typeof import('../languages/project').resolveModules>){
  const session=useRef<Session|undefined>(undefined);
  const revision=useRef(0);
  const [attempt,retry]=useState(0);
  const [result,publish]=useState<Snapshot>();
  const stop=()=>{
    revision.current++;
    session.current?.worker.terminate();
    session.current=undefined;
  };
  useEffect(()=>stop,[]);
  useEffect(()=>{
    const current=++revision.current;
    const valid=()=>revision.current===current;
    const report=(status:string,table?:SymbolTable)=>{
      if(valid())publish({files,other,status,table});
    };
    const fail=()=>{
      if(!valid())return;
      stop();
      publish({files,other,status:'Index unavailable'});
    };
    const timer=setTimeout(()=>{
      if(!valid())return;
      try{
        const positions=new Map(files.map((file,i)=>[file,i]));
        const active=positions.get(graph.entry)!;
        const imports:[number,string[]][]=[];
        const source=(graph.entry.appliedSource?.text??graph.entry.original?.text??'').slice(0,131072);
        for(const [target,names] of graph.edges.get(graph.entry)??[]){
          const index=positions.get(target);
          if(index!==undefined)imports.push([index,names]);
        }
        if(typeof Worker==='undefined'){
          const table=visibleSymbols(projectSymbols(files,other),active,imports);
          report('',applyNamedImports(table,files.map(f=>f.original?.path??f.name),active,source,language));
          return;
        }
        const client=session.current??(session.current={
          worker:new Worker(new URL('./definition.worker.ts',import.meta.url),{type:'module'}),
          known:new Set<number>()
        });
        const {worker,known}=client;
        const rows=files.map(f=>({id:programId(f.program),path:f.original?.path??f.name,original:!!f.original}));
        let cursor=0;
        const send=(message:IndexMessage)=>worker.postMessage(message);
        const advance=()=>{
          if(!valid())return;
          try{
            const changes:{id:number;program:SourceFile['program']}[]=[];
            let size=0;
            while(cursor<rows.length&&changes.length<32&&size<4096){
              const id=rows[cursor].id;
              const program=files[cursor++].program;
              if(known.has(id))continue;
              known.add(id);
              changes.push({id,program});
              size+=program.length;
            }
            if(changes.length){
              send({kind:'update',revision:current,changes});
              return;
            }
            // Worker messages are FIFO. Mirror eviction when finish is queued,
            // even if a newer revision supersedes its response.
            client.known=new Set(rows.map(row=>row.id));
            send({kind:'finish',revision:current,files:rows,active,imports,language,source,other:other.map(({path})=>({path}))});
          }catch{fail();}
        };
        worker.onerror=worker.onmessageerror=fail;
        worker.onmessage=({data}:MessageEvent<{revision:number;table?:SymbolTable}>)=>{
          if(!valid()||data.revision!==current)return;
          if(data.table)report('',data.table);
          else{
            report('Indexing '+cursor+'/'+files.length);
            advance();
          }
        };
        report('Indexing project');
        advance();
      }catch{fail();}
    },100);
    return ()=>{clearTimeout(timer);revision.current++;};
  },[files,other,attempt,graph,language]);
  const latest=result?.files===files&&result.other===other?result:undefined;
  const status=latest?.status??'Indexing project';
  const busy=status.startsWith('Indexing');
  return {symbols:latest?.table,status,busy,action:()=>{
    if(busy){
      stop();
      publish({files,other,status:'Index paused'});
    }else retry(n=>n+1);
  }};
}
