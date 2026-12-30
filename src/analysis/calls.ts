import type { Expr, Stmt } from '../types';
import type { SourceFile } from '../languages/project';
import { exprsOf, subBlocks, walkExpr } from '../types/ast';

type Location = { file:number; block:string };
type Definition = Location & { name:string; params:string[]; key:string };
type Call = Location & {
  name:string; caller:string; args:Expr[]; target?:Definition;
  status:'resolved'|'external'|'ambiguous'|'arity';
};
type Scope = { outer?:Scope; names:Map<string,Definition[]> };
type Pending = Omit<Call,'status'> & { scope:Scope };

function insert(map:Scope['names'], item:Definition) {
  const group=map.get(item.name);
  if (group) group.push(item); else map.set(item.name,[item]);
}

// Resolution follows the block model. Only top-level declarations are visible across files.
export function resolveCalls(files:SourceFile[]) {
  const global:Scope={names:new Map()};
  const definitions:Definition[]=[];
  const pending:Pending[]=[];
  const links=new Map<string,Call[]>(), incoming=new Map<string,Call[]>();
  function visit(ss:Stmt[],file:number,scope:Scope,caller:string) {
    for (const s of ss) {
      if (s.kind==='function') {
        const key='fn'+definitions.length;
        const fn={key,name:s.name,params:s.params,block:s.id,file};
        definitions.push(fn);
        insert(scope.names,fn);
        if (scope.outer===global) insert(global.names,fn);
        visit(s.body,file,{outer:scope,names:new Map()},key);
        continue;
      }
      const call=(name:string,args:Expr[])=>pending.push({file,block:s.id,scope,caller,name,args});
      if (s.kind==='invoke') call(s.name,s.args);
      for (const e of exprsOf(s)) walkExpr(e,x=>{if(x.k==='call') call(x.name,x.args);});
      for (const children of subBlocks(s)) visit(children,file,scope,caller);
    }
  }
  files.forEach((f,i)=>visit(f.program,i,{outer:global,names:new Map()},'file'+i));
  const calls:Call[]=pending.map(({scope,...site})=>{
    let cursor:Scope|undefined=scope;
    while (cursor && !cursor.names.has(site.name)) cursor=cursor.outer;
    const candidates=cursor?.names.get(site.name)??[];
    const target=candidates.length===1?candidates[0]:undefined;
    const status=target?(target.params.length===site.args.length?'resolved':'arity'):candidates.length?'ambiguous':'external';
    const edge:Call={...site,target,status};
    if (!links.has(site.caller)) links.set(site.caller,[]);
    links.get(site.caller)!.push(edge);
    if (target) {
      if (!incoming.has(target.key)) incoming.set(target.key,[]);
      incoming.get(target.key)!.push(edge);
    }
    return edge;
  });
  return {definitions,calls,links,incoming};
}

// Only rename references that resolve uniquely. Local bindings and opaque source may hide references.
export type FunctionTarget={file:number;block:string;name:string};
export function renameFunction(files:SourceFile[], target:string|FunctionTarget, next:string) {
  const index=resolveCalls(files);
  const fn=index.definitions.find(d=>typeof target==='string'?d.key===target:
    d.file===target.file&&d.block===target.block&&d.name===target.name);
  if(!fn)throw Error('The selected function has changed. Select it again before renaming.');
  if (!/^[A-Za-z_]\w*$/.test(next)) throw Error('Use a valid function identifier.');
  if (fn.name===next) return files;
  const old=fn.name;
  if (index.definitions.some(d=>d.name===next || (d.name===old && d!==fn)) ||
      index.calls.some(c=>c.name===next || (c.name===old && c.target!==fn))) {
    throw Error('Ambiguous function or existing call with this name.');
  }
  const conflict=(v:string)=>v===old || v===next;
  const update=(ss:Stmt[])=>{
    const work=[ss];
    while (work.length) {
      for (const s of work.pop()!) {
        if (s.kind==='custom') throw Error('Custom blocks may contain hidden references. Review them manually.');
        if (s.kind==='function') {
          if (s.params.some(conflict)) throw Error('Name conflicts with a parameter.');
          if(s.name===old) s.name=next;
        } else if (s.kind==='invoke') {
          if (s.name===old) s.name=next;
        } else if ('name' in s && conflict(s.name)) throw Error('Name conflicts with a variable.');
        for (const e of exprsOf(s)) walkExpr(e,x=>{
          if(x.k==='custom'||(x.k==='var'&&conflict(x.n))) throw Error('Cannot verify all references.');
          if(x.k==='call'&&x.name===old) x.name=next;
        });
        work.push(...subBlocks(s));
      }
    }
  };
  const changed=new Set([fn.file,...(index.incoming.get(fn.key)??[]).map(c=>c.file)]);
  return files.map((f,i)=>{
    const program=changed.has(i)?structuredClone(f.program):f.program;
    update(program);
    return changed.has(i)?{...f,program}:f;
  });
}
