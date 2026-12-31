import {useEffect,useState} from 'react';
import {THEMES} from '../../themes';
import {saveText} from '../../services/tauriBridge';

export interface Preferences {
  theme:string;
  fontSize:number;
  font:'default'|'consolas'|'courier';
  blockScale:number;
  reducedMotion:boolean;
  compact:boolean;
  accent:string;
}
export const defaults:Preferences={theme:'light-plus',fontSize:15,font:'default',blockScale:100,reducedMotion:false,compact:false,accent:''};
const key='graft-appearance-v1';
const known=(theme:unknown)=>theme==='system'||THEMES.some(t=>t.id===theme);
export function parsePreferences(input:unknown):Preferences{
  if(!input||typeof input!=='object')throw Error('Choose a Graft appearance file.');
  const p=input as Preferences;
  if(!known(p.theme)||!['default','consolas','courier'].includes(p.font)||
    !Number.isInteger(p.fontSize)||p.fontSize<12||p.fontSize>24||
    !Number.isInteger(p.blockScale)||p.blockScale<75||p.blockScale>150||
    typeof p.compact!=='boolean'||typeof p.reducedMotion!=='boolean'||
    typeof p.accent!=='string'||(p.accent!==''&&!/^#[a-f\d]{6}$/i.test(p.accent)))
    throw Error('Invalid appearance settings. Your preferences are unchanged.');
  return {theme:p.theme,fontSize:p.fontSize,font:p.font,blockScale:p.blockScale,
    reducedMotion:p.reducedMotion,compact:p.compact,accent:p.accent};
}
function read(){
  try{
    const stored=localStorage.getItem(key);
    if(stored)return parsePreferences(JSON.parse(stored));
    const theme=localStorage.getItem('theme');
    if(theme&&known(theme))return {...defaults,theme};
  }catch{/* corrupt or disabled storage */}
  return defaults;
}
export function useAppearance(){
  const [prefs,setPrefs]=useState(read);
  const [dark,setDark]=useState(()=>window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(()=>{
    const query=window.matchMedia('(prefers-color-scheme: dark)');
    const change=()=>setDark(query.matches);
    query.addEventListener('change',change);
    return ()=>query.removeEventListener('change',change);
  },[]);
  const resolved=prefs.theme==='system'?(dark?'dark-plus':'light-plus'):prefs.theme;
  const theme=THEMES.find(t=>t.id===resolved)??THEMES[1];
  useEffect(()=>{
    const root=document.documentElement;
    root.dataset.theme=theme.id;
    root.style.colorScheme=theme.dark?'dark':'light';
    root.dataset.motion=prefs.reducedMotion?'reduce':'auto';
    root.style.setProperty('--code-fs',prefs.fontSize+'px');
    root.style.setProperty('--code-lh',Math.round(prefs.fontSize*1.7)+'px');
    root.style.setProperty('--gutter',Math.max(48,prefs.fontSize*4)+'px');
    if(prefs.font==='default')root.style.removeProperty('--mono');
    else root.style.setProperty('--mono',prefs.font==='consolas'?'Consolas, monospace':'"Courier New", monospace');
    // Blend toward the foreground to keep custom accents legible on both palettes.
    for(const token of ['--acc','--g1']){
      if(prefs.accent&&theme.id!=='contrast')root.style.setProperty(token,'color-mix(in srgb, '+prefs.accent+' 35%, var(--fg))');
      else root.style.removeProperty(token);
    }
    try{
      localStorage.setItem(key,JSON.stringify(prefs));
      localStorage.setItem('theme',prefs.theme);
    }catch{/* preferences remain usable in memory */}
    let meta=document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
    if(!meta){meta=document.createElement('meta');meta.name='theme-color';document.head.appendChild(meta);}
    meta.content=theme.swatch[0];
  },[prefs,theme]);
  return {prefs,setPrefs,theme};
}

export function Appearance({value,change}:{value:Preferences;change:(p:Preferences)=>void}){
  const [status,setStatus]=useState('');
  const patch=(p:Partial<Preferences>)=>change({...value,...p});
  const report=(error:unknown)=>setStatus(error instanceof Error?error.message:String(error));
  const load=async(file:File)=>{
    if(file.size>8192)throw Error('Choose a settings file under 8 KB.');
    change(parsePreferences(JSON.parse(await file.text())));
    setStatus('Appearance imported.');
  };
  return <div className="appearance">
    <fieldset><legend>Color theme</legend>
      <div className="palette-grid">{[...THEMES,{id:'system',name:'System',swatch:['#f4f7fd','#171c2b']}].map(t=>
        <button className="item" key={t.id} aria-pressed={value.theme===t.id} onClick={()=>patch({theme:t.id})}>
          <i aria-hidden style={{background:'linear-gradient(125deg,'+t.swatch[0]+' 60%,'+t.swatch[1]+' 60%)'}}/>{t.name}
        </button>)}</div>
      {value.theme!=='contrast'&&<div className="accent-choice"><label>Accent tint <input type="color" value={value.accent||'#2f5bd8'} onChange={e=>patch({accent:e.target.value})}/></label>
        <button className="btn" disabled={!value.accent} onClick={()=>patch({accent:''})}>Default</button></div>}
    </fieldset>
    <fieldset><legend>Reading</legend>
      <label>Editor font<select value={value.font} onChange={e=>patch({font:e.target.value as Preferences['font']})}>
        <option value="default">Default mono</option><option value="consolas">Consolas</option><option value="courier">Courier New</option>
      </select></label>
      <label>Code size <output>{value.fontSize} px</output>
        <input type="range" min={12} max={24} value={value.fontSize} onChange={e=>patch({fontSize:e.target.valueAsNumber})}/></label>
      <label>Block scale <output>{value.blockScale}%</output>
        <input type="range" min={75} max={150} step={5} value={value.blockScale} onChange={e=>patch({blockScale:e.target.valueAsNumber})}/></label>
      <label><input type="checkbox" checked={value.reducedMotion} onChange={e=>patch({reducedMotion:e.target.checked})}/> Reduce motion</label>
      <label><input type="checkbox" checked={value.compact} onChange={e=>patch({compact:e.target.checked})}/> Compact navigation</label>
    </fieldset>
    <div className="appearance-actions">
      <button className="btn" onClick={()=>void saveText('graft-appearance.json',JSON.stringify(value,null,2)).then(path=>setStatus(path?'Saved '+path:'')).catch(report)}>Export</button>
      <label className="btn">Import<input aria-label="Import appearance" type="file" accept=".json" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file)void load(file).catch(report);
      }}/></label>
      <button className="btn" onClick={()=>{change(defaults);setStatus('Defaults restored.');}}>Reset</button>
    </div>
    <span role="status">{status}</span>
  </div>;
}
