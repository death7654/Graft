import type { LanguageConfigJSON } from '../types';
import type { Reader } from './importProject';
import {SCHEMA_VERSION,blockRegistry} from './contracts';
import {grammarBinding,grammarKind,SyntaxSession} from './syntax';
import { parseCode } from './parser';

function hash(text:string){
  let value=2166136261;
  for(let i=0;i<text.length;i++)value=Math.imul(value^text.charCodeAt(i),16777619);
  return value>>>0;
}

// Lives only in a worker. postMessage clones the result, so consumers cannot mutate cached trees.
export class ImportCache {
  private entries=new Map<string,{binding?:object;source:string;session:SyntaxSession;hash:number;mtime?:number;result:ReturnType<Reader>}>();
  private characters=0;
  private config='';
  constructor(private readonly capacity=2_000_000,private readonly maxFiles=5000) {}
  reader(languages:LanguageConfigJSON[]):Reader {
    const config=JSON.stringify([SCHEMA_VERSION,blockRegistry.all(),languages,languages.map(grammarKind)]);
    if (config!==this.config) {
      for(const entry of this.entries.values())entry.session.dispose();
      this.entries.clear();
      this.characters=0;
      this.config=config;
    }
    return (file,lang)=>{
      const key=lang.id+'\0'+file.path;
      const digest=hash(file.text);
      const binding=grammarBinding(lang);
      let prior=this.entries.get(key);
      if(prior&&(prior.binding!==binding||prior.result.report?.schema_version!==SCHEMA_VERSION)){
        prior.session.dispose();
        this.entries.delete(key);
        this.characters-=prior.source.length;
        prior=undefined;
      }
      if (prior) {
        this.entries.delete(key);
        if (prior.mtime===file.mtime&&prior.hash===digest&&prior.source===file.text) {
          this.entries.set(key,prior);
          return prior.result;
        }
        this.characters-=prior.source.length;
      }
      const session=prior?.session??new SyntaxSession();
      const result=parseCode(file.text,lang,undefined,session,{path:file.path});
      if (file.text.length<=this.capacity && this.maxFiles>0) {
        while (this.characters+file.text.length>this.capacity || this.entries.size>=this.maxFiles) {
          const oldest=this.entries.keys().next().value!;
          this.characters-=this.entries.get(oldest)!.source.length;
          this.entries.get(oldest)!.session.dispose();
          this.entries.delete(oldest);
        }
        this.entries.set(key,{binding,source:file.text,result,session,hash:digest,mtime:file.mtime});
        this.characters+=file.text.length;
      } else session.dispose();
      return result;
    };
  }
}
