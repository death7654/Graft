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
export function startProgram(file:SourceFile,call?:string):SourceFile['program']{
  if(file.hasMain&&call!==undefined)throw Error('This file already has a main function.');
  if(call!==undefined){
    const matches=file.program.filter(s=>s.kind==='function'&&s.name===call&&!s.params.length);
    if(!call||matches.length!==1)throw Error('Choose a unique function with no arguments.');
    return [...file.program,{id:crypto.randomUUID(),kind:'invoke',name:call,args:[]}];
  }
  return file.program;
}
export function chooseEntry(files:SourceFile[],index:number,call?:string):SourceFile[]{
  const file=files[index];
  if(!file)throw Error('The selected file is no longer available.');
  const program=startProgram(file,call);
  return files.map((file,i)=>i!==index?{...file,entry:undefined}:{
    ...file,entry:true,hasMain:true,program
  });
}
