import { exprsOf, subBlocks, walkExpr } from '../types/ast';
import type { Stmt } from '../types';
import type { SourceFile } from '../languages/project';

type Site = { symbol:string; scope:string; block:string; role:'function'|'parameter'|'read'|'write'|'call'|'type'|'block' };
const cache = new WeakMap<Stmt[],Site[]>();

/** Lexical occurrences, not a type resolver. Reuse unchanged immutable file programs. */
export function occurrences(program: Stmt[]) {
  const existing = cache.get(program);
  if (existing) return existing;
  const sites:Site[]=[];
  const visit = (ss:Stmt[],scope:string) => {
    for (const s of ss) {
      const add=(symbol:string,role:Site['role'],owner=scope) => sites.push({symbol,role,scope:owner,block:s.id});
      if (s.kind==='function') {
        add(s.name,'function');
        const nested = scope ? scope+'.'+s.name : s.name;
        for (const p of s.params) add(p,'parameter',nested);
        visit(s.body,nested);
        continue;
      }
      if (s.kind==='invoke') add(s.name,'call');
      else if (s.kind==='custom') {
        add(s.block,'block');
        if (s.fields.name && /\.(class_def|struct_def|enum_def|interface|alias)$/.test(s.block)) add(s.fields.name,'type');
      } else if ('name' in s) {
        add(s.name,'write');
        if (s.kind==='change'||s.kind==='push') add(s.name,'read');
      }
      for (const e of exprsOf(s)) walkExpr(e,x=>{
        if (x.k==='call') add(x.name,'call');
        if (x.k==='var') add(x.n,'read');
      });
      for (const body of subBlocks(s)) visit(body,scope);
    }
  };
  visit(program,'');
  cache.set(program,sites);
  return sites;
}

export function symbolIndex(files:SourceFile[]) {
  const byName = new Map<string,(Site & {file:number})[]>();
  let count=0;
  files.forEach((f,file)=>{
    for (const site of occurrences(f.program)) {
      let list=byName.get(site.symbol);
      if (!list) byName.set(site.symbol,list=[]);
      list.push({...site,file});
      count++;
    }
  });
  return {byName,count};
}
