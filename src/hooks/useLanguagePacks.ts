import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {stagePackBlocks} from '../components/blockly/customBlocks';
import { BUILTIN,blockRegistry } from '../languages/builtin';
import {syntaxOf} from '../languages/syntax';
import {packLimits,readPackFile} from '../languages/packLimits';
import { validatePack, type PackReport } from '../languages/pack';
import { packStore } from '../services/tauriBridge';
import type { LanguageConfigJSON } from '../types';

export interface InstallReport extends PackReport { installed: LanguageConfigJSON[] }

function compatiblePack(value:unknown):PackReport{
  const result=validatePack(value);
  if(!result.pack)return result;
  const manifest=blockRegistry.get(result.pack.id);
  if(manifest&&syntaxOf(result.pack)?.grammar!==manifest.grammar)
    return {warnings:result.warnings,errors:['syntax.grammar: '+result.pack.id+' requires '+manifest.grammar+
      '. Use a distinct pack ID for a different grammar.']};
  const defaults=BUILTIN.find(p=>p.id===result.pack?.id)?.collections;
  if(defaults&&!result.pack.collections)result.pack={...result.pack,collections:defaults};
  return result;
}

/** Built-in languages plus the user's own packs, loaded from disk (desktop) or browser storage, and installable at any time. */
export function useLanguagePacks() {
  const writing=useRef(false);
  const [user, setUser] = useState<LanguageConfigJSON[]>([]);
  const [ready, setReady] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    packStore.list().then(items => {
      const ok: LanguageConfigJSON[] = []; const bad: string[] = [];
      for (const it of items) {
        try {
          const r=compatiblePack(readPackFile(it.text).value);
          if(!r.pack)throw Error(r.errors[0]);
          const id=r.pack.id.toLowerCase();
          if(id.length>64||ok.some(p=>p.id.toLowerCase()===id)||
            BUILTIN.some(p=>p.id.toLowerCase()===id&&p.id!==r.pack!.id))
            throw Error('Invalid or conflicting language id '+r.pack.id);
          stagePackBlocks([r.pack],[...BUILTIN,...ok]);
          ok.push(r.pack);
        }catch(e){bad.push(it.file+': '+String(e));}
      }
      if (alive) { setUser(ok); setProblems(bad); setReady(true); }
     }).catch(error=>{if(alive){setProblems([String(error)]);setReady(true);}});
    return () => { alive = false; };
  }, []);

  const langs = useMemo(() => {
    const byId = new Map(user.map((p) => [p.id, p]));
    const merged = BUILTIN.map((b) => byId.get(b.id) ?? b);
    return [...merged, ...[...byId.values()].filter((p) => !BUILTIN.some((b) => b.id === p.id))];
  }, [user]);

  const install=useCallback(async (files:{text:string;name:string}[]):Promise<InstallReport>=>{
    const errors:string[]=[],warnings:string[]=[];
    const failed={installed:[],errors,warnings};
    if(!ready||writing.current)return {...failed,errors:['Wait for the current language operation to finish.']};
    writing.current=true;
    try{
      const installed:LanguageConfigJSON[]=[];
      let remaining=packLimits.batchBytes;
      let count=0;
      if(files.length>packLimits.files)throw Error('Too many language files in one install');
      const ids=new Set<string>();
      const known=new Map(langs.map(p=>[p.id.toLowerCase(),p.id]));
      for(const file of files){
        try{
          const {value:raw,bytes}=readPackFile(file.text,remaining);
          remaining-=bytes;
          const list=Array.isArray(raw)?raw:[raw];
          count+=list.length;
          if(count>packLimits.files)throw Error('Too many language packs in one install');
          if(!list.length)errors.push(file.name+': empty language list');
          list.forEach((value,i)=>{
            const label=file.name+' #'+(i+1);
            const r=compatiblePack(value);
            errors.push(...r.errors.map(e=>label+': '+e));
            warnings.push(...r.warnings.map(w=>label+': '+w));
            if(!r.pack)return;
            const key=r.pack.id.toLowerCase();
            if(ids.has(key)||(known.has(key)&&known.get(key)!==r.pack.id))
              errors.push(label+': conflicting language id '+r.pack.id);
            else if(key.length>64)errors.push(label+': language id exceeds 64 characters');
            else {ids.add(key);installed.push(r.pack);}
          });
        }catch(error){errors.push(file.name+': '+String(error));}
      }
      if(errors.length||!installed.length)return failed;
      stagePackBlocks(installed,langs);
      const serialized=installed.map((p):[string,string]=>[p.id,JSON.stringify(p)]);
      // Validation adds generated definitions. Check the actual stored form too.
      for(const [,text] of serialized)readPackFile(text);
      await packStore.saveAll(serialized);
      setUser(old=>[...old.filter(p=>!ids.has(p.id.toLowerCase())),...installed]);
      return {installed,errors,warnings};
    }catch(error){
      errors.push(String(error));
      return failed;
    }finally{writing.current=false;}
  },[ready,langs]);

  const remove=useCallback(async (id:string)=>{
    if(!ready||writing.current)throw Error('Wait for the current language operation to finish.');
    writing.current=true;
    try{
      await packStore.remove(id);
      setUser(old=>old.filter(p=>p.id!==id));
    }finally{writing.current=false;}
  },[ready]);
  const isUser = useCallback((id: string) => user.some((p) => p.id === id), [user]);
  const isBuiltin = useCallback((id: string) => BUILTIN.some((p) => p.id === id), []);
  return { langs, ready, problems, install, remove, isUser, isBuiltin };
}
