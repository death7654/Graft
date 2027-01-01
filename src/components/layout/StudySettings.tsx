import {useEffect,useState} from 'react';
import './studySettings.css';

export const shortcuts={Run:'F5',Step:'F10',Reset:'Shift+F5',Search:'Ctrl+K',Palette:'Ctrl+Shift+P',Focus:'Ctrl+Shift+F',Lab:'Ctrl+Shift+L',Swap:'Ctrl+\\'};
type Key=keyof typeof shortcuts;
const actions=Object.keys(shortcuts) as Key[];
const defaults={keys:shortcuts,palette:'Default',hidden:[] as string[],floating:true};
type Settings=typeof defaults;
const storage='graft-controls-v1';
export function chord(e:Pick<KeyboardEvent,'key'|'metaKey'|'ctrlKey'|'altKey'|'shiftKey'>){
  return (e.metaKey||e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+e.key.toUpperCase();
}
export function conflict(keys:typeof shortcuts,name:Key,value:string){
  if(typeof value!=='string'||!/^(?:(?:Ctrl\+)?(?:Shift\+)?F(?:[2-9]|10)|Ctrl\+(?:Shift\+)?[A-Z0-9\\])$/.test(value))
    return 'Use Ctrl with a letter or digit, or F2 through F10. Shift is optional.';
  if(/^(Ctrl\+(Shift\+)?[ACNPRSTVWXYZ]|Ctrl\+F[45])$/.test(value)&&value!=='Ctrl+Shift+P')return 'Reserved for editing or window controls.';
  const used=actions.find(k=>k!==name&&keys[k]===value);
  return used?'Already assigned to '+used+'.':'';
}
function read():Settings{
  try{
    const saved=JSON.parse(localStorage.getItem(storage)??'null');
    if(saved&&Array.isArray(saved.hidden)&&typeof saved.floating==='boolean'&&
      ['Default','Ocean','Sunset'].includes(saved.palette)&&actions.every(k=>!conflict(saved.keys,k,saved.keys[k])))return saved;
  }catch{/* Optional storage */}
  return defaults;
}
export function useControls(){
  const [settings,set]=useState(read);
  useEffect(()=>{
    document.documentElement.dataset.palette=settings.palette;
    try{localStorage.setItem(storage,JSON.stringify(settings));}catch{/* Keep session preferences */}
  },[settings]);
  useEffect(()=>{
    const viewport=window.visualViewport;
    const resize=()=>{
      const height=viewport&&viewport.scale===1?viewport.height:window.innerHeight;
      document.documentElement.style.setProperty('--study-height',height+'px');
      document.documentElement.toggleAttribute('data-typing',!!viewport&&height<window.innerHeight-100);
    };
    resize();viewport?.addEventListener('resize',resize);window.addEventListener('resize',resize);
    return ()=>{viewport?.removeEventListener('resize',resize);window.removeEventListener('resize',resize);};
  },[]);
  useEffect(()=>{
    // Browsers restore focus on dialog.close(), but removing a React modal
    // directly can leave the keyboard on the document body.
    let anchor:HTMLElement|undefined;
    const origins=new WeakMap<HTMLDialogElement,HTMLElement>();
    const remember=(event:FocusEvent)=>{
      if(!(event.target instanceof HTMLElement))return;
      const dialog=event.target.closest('dialog');
      if(dialog&&anchor&&!origins.has(dialog)&&!dialog.contains(anchor))origins.set(dialog,anchor);
      anchor=event.target;
    };
    const observer=new MutationObserver(changes=>{
      for(const change of changes)for(const node of Array.from(change.removedNodes)){
        if(!(node instanceof HTMLDialogElement))continue;
        const previous=origins.get(node);
        if(previous?.isConnected&&document.activeElement===document.body){
          previous.focus({preventScroll:true});
        }
      }
    });
    document.addEventListener('focusin',remember);
    observer.observe(document.body,{subtree:true,childList:true});
    return ()=>{observer.disconnect();document.removeEventListener('focusin',remember);};
  },[]);
  return {settings,set};
}
export function StudySettings({settings,set,study,restore}:{settings:Settings;set:(s:Settings)=>void;study:()=>void;restore:()=>void}){
  const [record,capture]=useState<Key>();
  const [message,report]=useState('');
  return <section className="study-options">
    <h3>Study workspace</h3>
    <button className="btn" onClick={study}>Focus on the editor</button>
    <button className="btn" onClick={restore}>Restore panel layout</button>
    <label>Accessible colors<select value={settings.palette} onChange={e=>set({...settings,palette:e.target.value})}>
      <option>Default</option><option>Ocean</option><option>Sunset</option>
    </select></label>
    <p>Ocean uses blue and amber. Sunset uses purple and gold. Choose Contrast in Themes for high contrast.</p>
    <h3>Toolbar</h3>
    {['Back','Step','Reset','Language'].map(item=><label key={item}><input type="checkbox" checked={!settings.hidden.includes(item)}
      onChange={e=>set({...settings,hidden:e.target.checked?settings.hidden.filter(x=>x!==item):[...settings.hidden,item]})}/> {item}</label>)}
    <label><input type="checkbox" checked={settings.floating} onChange={e=>set({...settings,floating:e.target.checked})}/> Floating mobile controls</label>
    <h3>Keyboard shortcuts</h3>
    <p>Choose an action and press the new shortcut. Escape cancels.</p>
    {actions.map(name=><button type="button" className="btn" key={name} data-record={record===name}
      onBlur={()=>capture(undefined)} onClick={()=>{capture(name);report('');}}
      onKeyDown={e=>{
        if(record!==name||e.key==='Tab')return;
        e.preventDefault();e.stopPropagation();
        if(e.key==='Escape'){capture(undefined);return;}
        if(['Shift','Control','Alt','Meta'].includes(e.key))return;
        const value=chord(e.nativeEvent),error=conflict(settings.keys,name,value);
        if(error){report(error);return;}
        set({...settings,keys:{...settings.keys,[name]:value}});capture(undefined);report(name+' assigned to '+value);
      }}>{name} · {record===name?'Press keys':settings.keys[name]}</button>)}
    <span role="status">{message}</span>
    <button className="btn" onClick={()=>{set(defaults);report('Controls restored.');}}>Reset controls</button>
  </section>;
}
