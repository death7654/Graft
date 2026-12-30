import type { SourceFile } from './project';
import type { ForeignFile } from './importProject';
import { validPath } from '../services/archive';

export type ProjectText = { encoding?:import('../services/sourceBytes').Encoding; path: string; text: string };

const header=/\.(?:h|hh|hpp|hxx|ipp|inl|tpp|inc)$/i;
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
      for(const dir of dirs)flags.push('-I',dir==='.'?dir:'./'+dir);
    }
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
