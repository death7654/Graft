import type {LanguageConfigJSON} from '../types';
import type {SourceFile} from './project';
import {presence} from './presence';
import {syntaxOf,treeOf} from './syntax';

export const requiresStart=(id:string)=>['rust','cpp','c','java','csharp'].includes(id);
const detected=new WeakMap<NonNullable<SourceFile['original']>,Map<string,boolean>>();
export function withEntry(file:SourceFile,lang:LanguageConfigJSON):SourceFile {
  if(!requiresStart(lang.id)||file.hasMain!==undefined)return file;
  if(!file.original)return {...file,hasMain:false};
  const original=file.original;
  const cache=detected.get(original)??new Map<string,boolean>();
  let hasMain=cache.get(lang.id);
  if(hasMain===undefined){
    const tree=treeOf(original.text,syntaxOf(lang));
    if(!tree)return {...file,hasMain:false};
    try{
      hasMain=!!presence(original.text,lang.id,{},tree.rootNode).present_counts.Entrypoint;
      cache.set(lang.id,hasMain);
      detected.set(original,cache);
    }finally{tree.delete();}
  }
  return {...file,hasMain};
}
export function chooseEntry(files:SourceFile[],index:number,call?:string):SourceFile[]{
  return files.map((file,i)=>i!==index?{...file,entry:undefined}:{
    ...file,entry:true,hasMain:true,program:call?[...file.program,{
      id:crypto.randomUUID(),kind:'invoke',name:call,args:[]
    }]:file.program
  });
}
