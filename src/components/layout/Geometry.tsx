import {useEffect,useState} from 'react';

export const experiences=['Beginner','Intermediate','Professional'] as const;
export type Experience=typeof experiences[number];
type LayoutDefaults={display:'blocks'|'code'|'split';output:boolean};
export interface Geometry {
  experience?:{version:1;mode:Experience;previous:LayoutDefaults};
  width:number;
  split:number;
  swapped:boolean;
  display:'blocks'|'code'|'split';
  output:boolean;
}
export const initial:Geometry={width:284,split:.58,swapped:false,display:'split',output:true};
const key='graft-layout-v1';
export function chooseExperience(layout:Geometry,mode?:Experience):Geometry{
  const {experience,...base}=layout;
  if(!mode)return {...base,...experience?.previous};
  const previous=experience?.previous??{display:layout.display,output:layout.output};
  return {...base,display:mode==='Beginner'?'blocks':mode==='Professional'?'code':'split',
    output:mode!=='Professional',experience:{version:1,mode,previous}};
}
export function readLayout():Geometry{
  try{
    const p=JSON.parse(localStorage.getItem(key)??'null');
    if(p&&Number.isInteger(p.width)&&p.width>=230&&p.width<=520&&
      typeof p.split==='number'&&p.split>=.2&&p.split<=.8&&typeof p.swapped==='boolean'&&
      ['blocks','code','split'].includes(p.display)&&typeof p.output==='boolean'){
      const e=p.experience;
      if(e?.version!==1||!experiences.includes(e.mode)||!['blocks','code','split'].includes(e.previous?.display)||
         typeof e.previous?.output!=='boolean')delete p.experience;
      return p;
    }
  }catch{/* corrupt or unavailable storage */}
  return initial;
}
export function useGeometry(){
  const [geometry,set]=useState(readLayout);
  useEffect(()=>{
    const save=()=>{try{localStorage.setItem(key,JSON.stringify(geometry));}catch{/* optional */}};
    const timer=setTimeout(save,120);
    window.addEventListener('pagehide',save);
    return ()=>{clearTimeout(timer);window.removeEventListener('pagehide',save);};
  },[geometry]);
  return [geometry,set] as const;
}
export function SidebarDivider({width,resize}:{width:number;resize:(v:number)=>void}){
  const [viewport,setViewport]=useState(window.innerWidth);
  useEffect(()=>{
    const update=()=>setViewport(window.innerWidth);
    window.addEventListener('resize',update);
    return ()=>window.removeEventListener('resize',update);
  },[]);
  const max=Math.min(520,Math.floor(viewport*.42));
  const clamp=(v:number)=>Math.min(max,Math.max(230,Math.round(v)));
  const current=clamp(width);
  return <div role="separator" tabIndex={0} className="side-resize" aria-label="Resize side panel" aria-orientation="vertical"
    aria-valuemin={230} aria-valuemax={max} aria-valuenow={current} aria-valuetext={current+' pixels'}
    title="Drag or use arrow keys. Double-click to reset."
    onDoubleClick={()=>resize(initial.width)} onKeyDown={e=>{
      const step=e.shiftKey?40:10;
      const next=({ArrowLeft:current-step,ArrowRight:current+step,Home:230,End:max,Enter:initial.width} as Record<string,number>)[e.key];
      if(typeof next==='number'){e.preventDefault();resize(clamp(next));}
    }}
    onPointerDown={e=>{if(e.button===0){e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);}}}
    onPointerMove={e=>{
      const h=e.currentTarget;
      if(h.hasPointerCapture(e.pointerId))resize(clamp(e.clientX-h.parentElement!.getBoundingClientRect().left));
    }}/>;
}
