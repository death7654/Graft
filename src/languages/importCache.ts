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
  // Syntax trees live in WASM and can cost much more than their source.
  // Evict them independently of the cheaper parsed program and report.
  private trees=new Map<string,SyntaxSession>();
  constructor(private readonly capacity=2_000_000,private readonly maxFiles=5000,
    private readonly maxSessions=64) {}
  get usage(){
    return {files:this.entries.size,characters:this.characters,sessions:this.trees.size};
  }
  dispose(){
    for(const session of this.trees.values())session.dispose();
    this.trees.clear();
    this.entries.clear();
    this.characters=0;
  }
  private evict(key:string){
    const entry=this.entries.get(key)!;
    entry.session.dispose();
    this.trees.delete(key);
    this.characters-=entry.source.length;
    this.entries.delete(key);
  }
  reader(languages:LanguageConfigJSON[]):Reader {
    const config=JSON.stringify([SCHEMA_VERSION,blockRegistry.all(),languages,languages.map(grammarKind)]);
    if (config!==this.config) {
      this.dispose();
      this.config=config;
    }
    return (file,lang)=>{
      const key=lang.id+'\0'+file.path;
      const digest=hash(file.text);
      const binding=grammarBinding(lang);
      let prior=this.entries.get(key);
      if(prior&&(prior.binding!==binding||prior.result.report?.schema_version!==SCHEMA_VERSION)){
        this.evict(key);
        prior=undefined;
      }
      if (prior) {
        this.entries.delete(key);
        this.trees.delete(key);
        if (prior.hash===digest&&prior.source===file.text) {
          prior.mtime=file.mtime;
          if(prior.session.retained)this.trees.set(key,prior.session);
          this.entries.set(key,prior);
          return prior.result;
        }
        this.characters-=prior.source.length;
      }
      const session=prior?.session??new SyntaxSession();
      let result:ReturnType<Reader>;
      try{result=parseCode(file.text,lang,undefined,session,{path:file.path});}
      catch(error){session.dispose();throw error;}
      if (file.text.length<=this.capacity && this.maxFiles>0) {
        while (this.characters+file.text.length>this.capacity || this.entries.size>=this.maxFiles) {
          const oldest=this.entries.keys().next().value!;
          this.evict(oldest);
        }
        this.entries.set(key,{binding,source:file.text,result,session,hash:digest,mtime:file.mtime});
        this.characters+=file.text.length;
        if(session.retained)this.trees.set(key,session);
        while(this.trees.size>Math.max(0,this.maxSessions)){
          const oldest=this.trees.keys().next().value!;
          this.trees.get(oldest)!.dispose();
          this.trees.delete(oldest);
        }
      } else session.dispose();
      return result;
    };
  }
}
