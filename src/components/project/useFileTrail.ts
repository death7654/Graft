import {useEffect,useMemo,useState} from 'react';
import type {SourceFile} from '../../languages/project';

export type Trail={entries:string[];cursor:number};
export function visit(trail:Trail,key:string):Trail{
  if(trail.entries[trail.cursor]===key)return trail;
  const entries=[...trail.entries.slice(0,trail.cursor+1),key].slice(-100);
  return {entries,cursor:entries.length-1};
}
export function useFileTrail(files:SourceFile[],active:number,epoch:number,open:(i:number)=>void){
  const keys=useMemo(()=>files.map(f=>f.original?.path??f.name),[files]);
  const positions=useMemo(()=>new Map(keys.map((key,i)=>[key,i])),[keys]);
  const current=keys[active];
  const [state,set]=useState({epoch,trail:visit({entries:[],cursor:-1},current),pins:[] as string[]});
  useEffect(()=>{
    set(old=>{
      if(epoch!==old.epoch)return {epoch,trail:visit({entries:[],cursor:-1},current),pins:[]};
      const trail=visit(old.trail,current);
      const pins=old.pins.filter(key=>positions.has(key));
      return trail===old.trail&&pins.length===old.pins.length?old:{epoch,trail,pins};
    });
  },[current,epoch,positions]);
  const {trail,pins}=state;
  function destination(direction:number){
    for(let i=trail.cursor+direction;i>=0&&i<trail.entries.length;i+=direction){
      const index=positions.get(trail.entries[i]);
      if(index!==undefined&&index!==active)return ()=>{
        set({...state,trail:{...trail,cursor:i}});
        open(index);
      };
    }
  }
  const pinned=pins.includes(current);
  const tabs=pins.flatMap(key=>positions.has(key)?[positions.get(key)!]:[]);
  for(let i=Math.max(0,active-12);i<=Math.min(files.length-1,active+12);i++)
    if(!pins.includes(keys[i]))tabs.push(i);
  return {tabs,pinned,back:destination(-1),forward:destination(1),
    toggle:()=>set({...state,pins:pinned?pins.filter(key=>key!==current):[...pins,current]})};
}
