import type {Node} from 'web-tree-sitter';
import type {Stmt} from '../types';
import {treeOf} from './syntax';

const kinds=['comment','line_comment','block_comment'];
export const isComment=(node:Node)=>kinds.includes(node.type);
export function nextCode(node:Node){
  let next=node.nextNamedSibling;
  while(next&&isComment(next))next=next.nextNamedSibling;
  return next;
}

// Preserve line breaks and UTF-16 offsets for diagnostics and source patches.
export function maskComments(text:string,ranges:Iterable<{pos:number;end:number}>){
  const parts:string[]=[];
  let cursor=0;
  for(const {pos,end} of ranges){
    if(end<=cursor)continue;
    const start=Math.max(cursor,pos);
    parts.push(text.slice(cursor,start),text.slice(start,end).replace(/[^\r\n]/g,' '));
    cursor=end;
  }
  return cursor?parts.join('')+text.slice(cursor):text;
}
export function codeOnly(text:string,root:Node){
  return maskComments(text,root.descendantsOfType(kinds).flatMap(n=>n?[{pos:n.startIndex,end:n.endIndex}]:[]));
}

// Older projects stored individual comments as statements. Keep uncertain
// cases and mixed code verbatim, even when a grammar is unavailable.
export function legacyComment(key:string,code:unknown):boolean{
  if(typeof code!=='string'||!/\.(code|native_unit)$/.test(key))return false;
  const id=key.split('.')[0];
  const raw=code.trim();
  if(!raw||!['/','#','-'].includes(raw[0]))return false;
  const text=raw.replace(/\u23ce/g,'\n');
  if(['python','ruby','r'].includes(id)&&/^#[^\r\n]*$/.test(text))return true;
  if(['rust','cpp','c','javascript','typescript','java','csharp'].includes(id)&&/^\/\/[^\r\n\u2028\u2029]*$/.test(text))return true;
  const tree=treeOf(text,{grammar:id==='typescript'?'javascript':id});
  if(!tree)return false;
  try{return !tree.rootNode.hasError&&!codeOnly(text,tree.rootNode).trim();}
  finally{tree.delete();}
}

// Copy changed paths only. The original source and undo snapshots stay intact.
export function withoutCommentBlocks(program:Stmt[]):Stmt[]{
  let changed=false;
  const result:Stmt[]=[];
  for(const stmt of program){
    if(stmt.kind==='custom'){
      if(!Object.keys(stmt.bodies).length&&legacyComment(stmt.block,stmt.fields.code)){
        changed=true;continue;
      }
      let bodies=stmt.bodies;
      for(const [key,body] of Object.entries(stmt.bodies)){
        const children=withoutCommentBlocks(body);
        if(children!==body)bodies={...bodies,[key]:children};
      }
      if(bodies!==stmt.bodies){changed=true;result.push({...stmt,bodies});continue;}
    }else if('body' in stmt){
      const body=withoutCommentBlocks(stmt.body);
      const other=stmt.kind==='if'?stmt.orelse:undefined;
      const orelse=other&&withoutCommentBlocks(other);
      if(body!==stmt.body||other!==orelse){
        changed=true;result.push({...stmt,body,...(orelse?{orelse}:{})});continue;
      }
    }
    result.push(stmt);
  }
  return changed?result:program;
}
export function cleanSavedFiles<T extends {program:Stmt[]}>(files:T[]){
  return files.map(file=>{
    let program=withoutCommentBlocks(file.program);
    if('original' in file&&file.original&&(!('hasMain' in file)||file.hasMain===undefined)){
      program=program.map(s=>{
        if(s.kind!=='custom'||s.sourceScope||!s.block.startsWith('rust.'))return s;
        const head=s.fields.head??s.fields.code??'';
        if(/^(?:pub(?:\([^)]*\))?\s+)?(?:(?:const|async|unsafe)\s+)*fn\s+/.test(head))
          return {...s,sourceScope:'definition'};
        if(/^(?:pub\b|#\[|(?:mod|use|impl|trait|struct|enum|type|static|const)\b)/.test(head))
          return {...s,sourceScope:'file'};
        return s;
      });
    }
    return program===file.program?file:{...file,program};
  });
}
