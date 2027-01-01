import type {Stmt} from '../types';
import type {SourceFile} from './project';
import {tokenize} from './highlight';
import type {LanguageConfigJSON} from '../types';

export type Declaration={template?:boolean;name:string;scope:string;block:string;signature:string;kind:'function'|'type'};
export type Definition=Declaration&{file:number;path:string};
export type SymbolTable={
  names:Map<string,Definition[]>;
  members:Map<string,Definition[]>;
  headers:string[];
  visible?:Map<string,Definition[]>;
};

// The editor replaces changed program arrays. Keep only immutable declaration
// data in the cache so a rename, file reorder or new root never reuses a path.
const cached=new WeakMap<Stmt[],Declaration[]>();
export function declarations(program:Stmt[]){
  const prior=cached.get(program);
  if(prior)return prior;
  const records:Declaration[]=[];
  function visit(body:Stmt[],scope:string){
    for(const s of body){
      if(s.kind==='function'){
        records.push({name:s.name,block:s.id,scope,kind:'function',signature:s.name+'('+s.params.join(', ')+')'});
      }else if(s.kind==='custom'){
        if(s.block==='cpp.generic_function'){
          records.push({template:true,name:s.fields.name,scope,block:s.id,kind:'function',signature:s.fields.name+'('+s.fields.type+' '+s.fields.argument+')'});
        }else if(s.block==='cpp.namespace'&&s.fields.space&&s.bodies.body){
          visit(s.bodies.body,scope+s.fields.space+'::');
        }else if((s.fields.name||s.fields.Record||s.fields.Choice||s.fields.alias)&&/\.(?:class_def|derived_class|struct_def|enum_def|interface|alias|alias_type)$/.test(s.block)){
          const name=s.fields.name||s.fields.Record||s.fields.Choice||s.fields.alias;
          records.push({name,block:s.id,scope,kind:'type',signature:name});
        }
      }
    }
  }
  visit(program,'');
  cached.set(program,records);
  return records;
}

export function projectSymbols(files:SourceFile[],other:ReadonlyArray<{path:string}>=[]):SymbolTable{
  return assembleSymbols(files.map(file=>({
    path:file.original?.path??file.name,original:!!file.original,records:declarations(file.program)
  })),other);
}

export function assembleSymbols(files:{path:string;original:boolean;records:Declaration[]}[],other:ReadonlyArray<{path:string}>):SymbolTable{
  const names=new Map<string,Definition[]>(),members=new Map<string,Definition[]>();
  const paths:string[]=[];
  function add(map:Map<string,Definition[]>,key:string,entry:Definition){
    const list=map.get(key);
    if(list)list.push(entry);else map.set(key,[entry]);
  }
  files.forEach((file,index)=>{
    const path=file.path;
    if(file.original)paths.push(path.replace(/\\/g,'/'));
    for(const d of file.records){
      const entry={...d,path,file:index};
      add(names,d.scope+d.name,entry);
      if(d.scope)add(members,d.scope,entry);
    }
  });
  for(const file of other)paths.push(file.path.replace(/\\/g,'/'));
  return {names,members,headers:projectHeaders(paths)};
}

export function projectHeaders(paths:string[]){
  const root=paths[0]?.split('/')[0]+'/';
  const skip=paths.length&&paths.every(path=>path.startsWith(root))?root.length:0;
  const headers=paths.filter(path=>/\.(?:h|hh|hpp|hxx|inc|inl|ipp|tpp)$/i.test(path)).map(path=>path.slice(skip));

  return headers;
}

// The project graph already resolves module imports. Local declarations shadow
// imported names. Keep every overload from the same owning scope.
export function visibleSymbols(table:SymbolTable,active:number,imports:[number,string[]][]){
  const visible=new Map<string,Definition[]>();
  for(const [name,defs] of table.names){
    const local=defs.filter(d=>d.file===active);
    if(local.length)visible.set(name,local);
  }
  for(const [file,keys] of imports)for(const key of keys){
    const name=key.replace(/^type:/,'');
    const all=table.names.get(name);
    // The generator picks a provider for ambiguous calls and emits a warning.
    // Navigation must still offer all candidates in that case.
    if(all?.some(d=>d.file!==file))continue;
    const candidates=all?.filter(d=>d.file===file);
    if(!candidates?.length||visible.get(name)?.[0].file===active)continue;
    visible.set(name,[...(visible.get(name)??[]),...candidates]);
  }
  table.visible=visible;
  return table;
}

export function definitionsFor(table:SymbolTable|undefined,name:string){
  return table?.visible?.get(name)??table?.names.get(name);
}

export function identifierAt(text:string,caret:number,language:LanguageConfigJSON){
  const left=text.slice(Math.max(0,caret-8192),caret).split('\n').pop()??'';
  const right=text.slice(caret,caret+512).split('\n')[0];
  const word=(left.match(/[A-Za-z_]\w*$/)?.[0]??'')+(right.match(/^\w+/)?.[0]??'');
  if(!word||!/^[A-Za-z_]/.test(word))return;
  let offset=0;
  const start=left.length-(left.match(/[A-Za-z_]\w*$/)?.[0].length??0);
  const token=tokenize(left+right,language).find(t=>{
    offset+=t.text.length;
    return offset>start;
  });
  if(token?.cls==='tk-c'||token?.cls==='tk-s')return;
  const prefix=left.replace(/[A-Za-z_]\w*$/,'');
  if(/(?:\.|->)$/.test(prefix))return;
  const qualifier=prefix.match(/(?:[A-Za-z_]\w*::)+$/)?.[0]??'';
  return qualifier+word;
}

// Resolve only explicit named imports from the applied source. A relative
// script path must match exactly. An ambiguous Python module stays ambiguous.
export function applyNamedImports(table:SymbolTable,paths:string[],active:number,text:string,language:string){
  if(!text||!['python','javascript','typescript'].includes(language))return table;
  const visible:NonNullable<SymbolTable['visible']>=table.visible??(table.visible=new Map());
  const normalize=(path:string)=>{
    const parts:string[]=[];
    for(const bit of path.replace(/\\/g,'/').split('/')){
      if(bit==='..')parts.pop();
      else if(bit&&bit!=='.')parts.push(bit);
    }
    return parts.join('/').replace(/\.(?:py|[cm]?[jt]sx?)$/,'').replace(/\/(?:__init__|index)$/,'');
  };
  const modules=paths.map(normalize);
  const base=paths[active]?.replace(/\\/g,'/').split('/').slice(0,-1).join('/')??'';
  const bind=(source:string,items:string,python:boolean)=>{
    const path=python?source.replace(/\./g,'/'):normalize(base+'/'+source);
    for(const item of items.split(',')){
      const match=/^\s*([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?\s*$/.exec(item);
      if(!match)continue;
      const original=match[1],alias=match[2]??original;
      if(visible.get(alias)?.some(d=>d.file===active))continue;
      const choices=table.names.get(original)?.filter(d=>{
        const owner=modules[d.file];
        return owner===path||python&&owner?.endsWith('/'+path);
      });
      if(choices?.length)visible.set(alias,choices);
    }
  };
  for(const line of text.split(/\r?\n/)){
    if(language==='python'){
      const from=/^from[ \t]+([\w.]+)[ \t]+import[ \t]+([^#]+)$/.exec(line);
      if(from)bind(from[1],from[2],true);
    }else{
      const from=/^import\s*\{([^}]+)\}\s*from\s*['"](\.{1,2}\/[^'"]+)['"]\s*;?\s*$/.exec(line);
      if(from)bind(from[2],from[1],false);
    }
  }
  return table;
}
