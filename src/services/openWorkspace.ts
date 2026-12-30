import {cleanSavedFiles} from '../languages/comments';
import {validPath} from './archive';
import {validateFiles} from './validateProject';
import type {Draft} from './drafts';
import type {Stmt} from '../types';

// Prepare everything that can reject file data before changing the disk binding,
// editing buffers, recent list or live Blockly workspace.
export function prepareWorkspace(text:string,defaults:Pick<Draft,'name'|'language'|'mode'>,
  languages:readonly string[],diskName?:string):Draft{
  const data=JSON.parse(text) as Partial<Draft>&{program?:Stmt[]};
  if(!data||typeof data!=='object'||(!Array.isArray(data.files)&&!Array.isArray(data.program)))
    throw Error('No Graft program found.');
  if(data.name!==undefined&&typeof data.name!=='string')throw Error('Invalid project name.');
  if(data.mode!==undefined&&data.mode!=='import'&&data.mode!=='copy')throw Error('Invalid project mode.');
  const language=data.language===undefined?defaults.language:data.language;
  if(typeof language!=='string'||!languages.includes(language))throw Error('Install the project language pack before opening this file.');
  const files:Draft['files']=data.files===undefined?[{name:'main',program:data.program!}]:data.files;
  validateFiles(files);
  if(files.filter(file=>file.entry===true).length>1)
    throw Error('Multiple build targets are pinned. Keep only one entry flag or clear them for automatic selection.');
  const active=data.active===undefined?0:data.active;
  if(!Number.isSafeInteger(active)||active<0||active>=files.length)throw Error('Invalid active file index.');
  const paths=new Set<string>();
  if(data.other!==undefined&&!Array.isArray(data.other))throw Error('Invalid project text files.');
  const other=(data.other??[]).map(file=>{
    if(typeof file?.path!=='string'||!validPath(file.path)||typeof file.text!=='string'||
       (file.reason!==undefined&&typeof file.reason!=='string')||paths.has(file.path.toLowerCase()))
      throw Error('Invalid or duplicate attachment.');
    paths.add(file.path.toLowerCase());
    return {...file,reason:file.reason??'Text attachment'};
  });
  for(const file of files){
    if((file.entry!==undefined&&typeof file.entry!=='boolean')||
       (file.hasMain!==undefined&&typeof file.hasMain!=='boolean'))throw Error('Invalid entry point flags.');
    const record=file.appliedSource;
    if(record!==undefined&&(!record||typeof record.text!=='string'||typeof record.path!=='string'||
       typeof record.language!=='string'))throw Error('Invalid applied source.');
  }
  return {name:diskName??data.name??defaults.name,language,mode:data.mode??defaults.mode,
    active,files:cleanSavedFiles(files),other};
}
