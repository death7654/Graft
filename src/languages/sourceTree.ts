import {isDataset} from '../services/dataset';
import type { SourceFile } from './project';
import type { ForeignFile } from './importProject';
import { validPath } from '../services/archive';

export type ProjectText = { encoding?:import('../services/sourceBytes').Encoding; path: string; text: string };

const header=/\.(?:h|hh|hpp|hxx|ipp|inl|tpp|inc)$/i;
export function importedEntry(language:string,sources:ProjectText[],original?:string){
  if(!original || !['cpp','c'].includes(language) || !sources.some(f=>header.test(f.path)))return;
  const path=original.slice(original.indexOf('/')+1);
  return sources.find(f=>f.path===original) ?? sources.find(f=>f.path===path);
}

// Match literal includes against path suffixes. Add only unique roots so a
// duplicate config.h in another package cannot win by import order.
function includeRoots(files:ProjectText[],headers:ProjectText[]){
  const names=new Set<string>();
  for(const file of files){
    if(!header.test(file.path)&&!/\.(?:c|cc|cpp|cxx)$/i.test(file.path))continue;
    for(const match of file.text.matchAll(/^[ \t]*#[ \t]*include[ \t]*[<"]([^>"\r\n]+)[>"]/gm))
      names.add(match[1].replace(/\\/g,'/').replace(/^\.\//,''));
  }
  const roots=new Map<string,string|null>();
  for(const {path} of headers){
    for(let i=-1;;){
      const suffix=path.slice(i+1);
      if(names.has(suffix))roots.set(suffix,roots.has(suffix)?null:i<0?'.':path.slice(0,i));
      i=path.indexOf('/',i+1);
      if(i<0)break;
    }
  }
  return roots.values();
}

export function nativeInputs(language:string,sources:ProjectText[],original:string|undefined,
  selected:ProjectText|undefined,generated:{name:string;content:string}[]){
  const cpp=language==='cpp'||language==='c';
  const flags:string[]=[];
  const attachments=selected?sources.filter(f=>f.path!==selected.path).map(f=>({name:f.path,content:f.text})):[...generated];
  if(cpp){
    const headers=sources.filter(f=>header.test(f.path));
    if(!selected){
      const taken=new Set(generated.map(f=>f.name.toLowerCase()));
      for(const f of headers)if(!taken.has(f.path.toLowerCase()))attachments.push({name:f.path,content:f.text});
    }
    if(headers.length){
      const dirs=new Set<string>();
      const path=selected?.path??sources.find(f=>original===f.path||original?.endsWith('/'+f.path))?.path;
      if(path?.includes('/'))dirs.add(path.slice(0,path.lastIndexOf('/')));
      dirs.add('.');
      if(headers.some(f=>f.path.startsWith('include/')))dirs.add('include');
      for(const root of includeRoots(sources,headers))if(root)dirs.add(root);
      for(const dir of dirs)flags.push('-I',dir==='.'?dir:'./'+dir);
    }
  }
  if(!selected){
    const taken=new Set(attachments.map(f=>f.name.toLowerCase()));
    for(const f of sources)if(isDataset(f.path)&&!taken.has(f.path.toLowerCase()))
      attachments.push({name:f.path,content:f.text});
  }
  return {attachments,flags};
}

/** Reconstruct folder-relative paths without flattening sibling packages. */
export function sourceTree(files: SourceFile[], other: ForeignFile[]): ProjectText[] {
  const all: ProjectText[] = [...files.flatMap(f => f.original ? [f.original] : []), ...other];
  const root = all[0]?.path.split('/')[0] + '/';
  const prefix = all.every(f => f.path.startsWith(root)) ? root.length : 0;
  const seen = new Set<string>();
  return all.map(f => {
    // Validate before stripping the shared directory, including single-file imports.
    if(!validPath(f.path))throw Error('Invalid source path '+f.path);
    const path = f.path.slice(prefix);
    if (!validPath(path) || seen.has(path.toLowerCase())) throw new Error('Invalid or duplicate source path ' + path);
    seen.add(path.toLowerCase());
    return {path,text:f.text,...(f.encoding?{encoding:f.encoding}:{})};
  });
}
