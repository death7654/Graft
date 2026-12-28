import type { LanguageConfigJSON } from '../types';
import type { Reader } from './importProject';
import {grammarKind} from './syntax';
import { parseCode } from './parser';

// Lives only in a worker. postMessage clones the result, so consumers cannot mutate cached trees.
export class ImportCache {
  private entries=new Map<string,{source:string;result:ReturnType<Reader>}>();
  private characters=0;
  private config='';
  constructor(private readonly capacity=2_000_000,private readonly maxFiles=5000) {}
  reader(languages:LanguageConfigJSON[]):Reader {
    const config=JSON.stringify([languages,languages.map(grammarKind)]);
    if (config!==this.config) {
      this.entries.clear();
      this.characters=0;
      this.config=config;
    }
    return (file,lang)=>{
      const key=lang.id+'\0'+file.path;
      const prior=this.entries.get(key);
      if (prior) {
        this.entries.delete(key);
        if (prior.source===file.text) {
          this.entries.set(key,prior);
          return prior.result;
        }
        this.characters-=prior.source.length;
      }
      const result=parseCode(file.text,lang);
      if (file.text.length<=this.capacity && this.maxFiles>0) {
        while (this.characters+file.text.length>this.capacity || this.entries.size>=this.maxFiles) {
          const oldest=this.entries.keys().next().value!;
          this.characters-=this.entries.get(oldest)!.source.length;
          this.entries.delete(oldest);
        }
        this.entries.set(key,{source:file.text,result});
        this.characters+=file.text.length;
      }
      return result;
    };
  }
}
