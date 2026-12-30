import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {stagePackBlocks} from '../components/blockly/customBlocks';
import { BUILTIN } from '../languages/builtin';
import { validatePack, type PackReport } from '../languages/pack';
import { packStore } from '../services/tauriBridge';
import type { LanguageConfigJSON } from '../types';

export interface InstallReport extends PackReport { installed: LanguageConfigJSON[] }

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
        try { const r = validatePack(JSON.parse(it.text)); if (r.pack) ok.push(r.pack); else bad.push(`${it.file}: ${r.errors[0]}${r.errors.length > 1 ? ` (+${r.errors.length - 1} more)` : ''}`); }
        catch (e) { bad.push(`${it.file}: not valid JSON (${e instanceof Error ? e.message : 'parse error'})`); }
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
      const ids=new Set<string>();
      const known=new Map(langs.map(p=>[p.id.toLowerCase(),p.id]));
      for(const file of files){
        try{
          const raw=JSON.parse(file.text);
          const list=Array.isArray(raw)?raw:[raw];
          if(!list.length)errors.push(file.name+': empty language list');
          list.forEach((value,i)=>{
            const label=file.name+' #'+(i+1);
            const r=validatePack(value);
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
      await packStore.saveAll(installed.map(p=>[p.id,JSON.stringify(p,null,2)]));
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
