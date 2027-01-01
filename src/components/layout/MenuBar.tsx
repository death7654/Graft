import { useLayoutEffect, useRef, useState } from 'react';
import {createPortal} from 'react-dom';
import {DropDownDiv,Tooltip,WidgetDiv} from 'blockly';
import './menu-layer.css';
import { ICONS, Icon, type IconName } from './Icons';

export interface MenuItem { detail?:string; disabled?:boolean; label: string; onClick: () => void; kbd?: string; checked?: boolean; icon?: IconName }
export interface Menu { separate?:boolean; label: string; items: MenuItem[] }

/** Desktop: classic dropdown menus. Compact (phones): one hamburger that opens a full-width sheet. */
export function MenuBar({ menus, compact = false, home }: { menus: Menu[]; compact?: boolean; home?:()=>void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [sub,setSub]=useState<number|null>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const triggers=useRef<(HTMLButtonElement|null)[]>([]);
  const last=useRef(false);
  const panel=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    if(open===null){setSub(null);return;}
    WidgetDiv.hide();
    DropDownDiv.hideWithoutAnimation();
    Tooltip.hide();
    document.body.classList.add('graft-menu-open');
    const overlays=document.querySelectorAll<HTMLElement>('.blocklyWidgetDiv,.blocklyDropDownDiv,.blocklyTooltipDiv,.blocklyFlyout,.blocklyContextMenu');
    const muted=Array.from(overlays).filter(el=>!el.hasAttribute('inert'));
    for(const el of muted)el.setAttribute('inert','');
    const items=Array.from(panel.current!.querySelectorAll<HTMLElement>('[role=menuitem],[role=menuitemcheckbox]')).filter(el=>!el.hasAttribute('disabled'));
    items[last.current?items.length-1:0]?.focus();
    last.current=false;
    const reposition=()=>{
      if(compact||!trigger.current||!panel.current)return;
      const r=trigger.current.getBoundingClientRect();
      setPos({left:Math.max(4,Math.min(r.left,window.innerWidth-panel.current.offsetWidth-6)),top:r.bottom+2});
      panel.current.style.maxHeight=Math.max(60,window.innerHeight-r.bottom-10)+'px';
    };
    reposition();
    window.addEventListener('resize',reposition);
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setOpen(null);trigger.current?.focus();}
      if(e.key==='Tab'){
        if(compact){
          const controls=Array.from(panel.current!.querySelectorAll('button'));
          const index=controls.indexOf(document.activeElement as HTMLButtonElement);
          e.preventDefault();
          controls[(index+(e.shiftKey?-1:1)+controls.length)%controls.length].focus();
        }else{trigger.current?.focus();setOpen(null);}
        return;
      }
      if(!compact&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){
        e.preventDefault();e.stopPropagation();
        const index=(open+(e.key==='ArrowRight'?1:-1)+menus.length)%menus.length;
        const el=triggers.current[index];if(el)show(index,el);
        return;
      }
      if(items.length&&['ArrowUp','ArrowDown','Home','End'].includes(e.key)){
        e.preventDefault();
        const index=items.indexOf(document.activeElement as HTMLElement);
        items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
      }
    };
    window.addEventListener('keydown',key,true);
    return ()=>{
      window.removeEventListener('resize',reposition);
      window.removeEventListener('keydown',key,true);
      document.body.classList.remove('graft-menu-open');
      for(const el of muted)el.removeAttribute('inert');
    };
  },[open,compact,sub]);
  const show = (i: number, el: HTMLElement) => { trigger.current=el; const r = el.getBoundingClientRect(); setPos({ left: Math.max(4, Math.min(r.left, window.innerWidth - 260)), top: r.bottom + 2 }); setOpen(i); };
  const run = (it: MenuItem) => { setOpen(null);trigger.current?.focus(); it.onClick(); };
  const item = (it: MenuItem,index:number) => (
    <button key={index+'-'+it.label} disabled={it.disabled} role={it.checked===undefined?'menuitem':'menuitemcheckbox'} aria-checked={it.checked} onClick={() => run(it)}>
      <span className="mi">{it.icon ? <Icon d={ICONS[it.icon]} size={16} /> : <i className="mi-gap" />}{it.detail?<span className="snapshot-label"><strong>{it.label}</strong><small>{it.detail}</small></span>:it.label}</span>
      {it.checked !== undefined ? (it.checked ? <Icon d={ICONS.check} size={14} /> : null) : it.kbd && <kbd>{it.kbd}</kbd>}
    </button>);

  if (compact) return (
    <nav className="menubar">
      <button className="hamburger" aria-label="Menu" aria-expanded={open !== null} onClick={e => {trigger.current=e.currentTarget;setOpen(open === null ? 0 : null);}}><Icon d={ICONS.menu} size={20} /></button>
      <strong className="brand">Graft</strong>
      {open !== null && createPortal(<div className="graft-menu-layer">
        <div className="backdrop" onClick={() => setOpen(null)} />
        <div className="msheet" ref={panel} role="menu" aria-label="Main menu">
          <div className="msheet-head"><b>{sub===null?'Menu':menus[sub].label}</b><button aria-label="Close menu" onClick={() => {setOpen(null);trigger.current?.focus();}}><Icon d={ICONS.close} size={18} /></button></div>
          {sub!==null?<><button role="menuitem" onClick={()=>setSub(null)}>← All menus</button>{menus[sub].items.map(item)}</>:menus.map((m,i) => m.separate?<button key={m.label} role="menuitem" onClick={()=>setSub(i)}>{m.label} →</button>:<div key={m.label} className="msheet-group"><div className="lbl">{m.label}</div>{m.items.map(item)}</div>)}
        </div></div>,document.body)}
    </nav>);

  return (
    <nav className="menubar" data-tauri-drag-region>
      <button className="brand studio-brand" aria-label="Open Graft home" title="Open Graft home" onClick={home}><svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="10" fill="currentColor"/>
        <path d="M10 24V10m0 10Q21 20 22 9" stroke="var(--bg)" strokeWidth="2.3" strokeLinecap="round" fill="none"/>
        <path d="M22 7c-5 0-7 3-7 7 5 0 7-3 7-7Z" fill="var(--leaf)"/>
      </svg>Graft</button>
      {menus.map((m, i) => (
        <div key={m.label} className="menu">
          <button ref={el=>{triggers.current[i]=el;}} onKeyDown={e=>{
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){
              e.preventDefault();last.current=e.key==='ArrowUp';show(i,e.currentTarget);
            }
          }} className={open === i ? 'on' : ''} aria-haspopup="menu" aria-expanded={open === i}
            onClick={(e) => (open === i ? setOpen(null) : show(i, e.currentTarget))} onMouseEnter={(e) => open !== null && show(i, e.currentTarget)}>{m.label}</button>
        </div>))}
      {open !== null && createPortal(<div className="graft-menu-layer">
        <div className="backdrop clear" onClick={() => setOpen(null)} />
        <div className="dropdown" ref={panel} role="menu" aria-label={menus[open].label} style={{ left: pos.left, top: pos.top }}>{menus[open].items.map(item)}</div></div>,document.body)}
    </nav>);
}
