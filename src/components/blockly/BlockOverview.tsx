import {useEffect,useMemo,useRef,useState} from 'react';
import type {BlockSvg,WorkspaceSvg} from 'blockly';
import {revealBlock} from './viewport';

type Props={workspace:WorkspaceSvg;selected:string|null;close:()=>void};
function label(block:BlockSvg){
  const name=block.getFieldValue('NAME');
  return block.type==='program_entry'?'Main':name?block.type.replaceAll('_',' ')+' · '+String(name):block.toString(64);
}
export function BlockOverview({workspace,selected,close}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,search]=useState('');
  const [page,go]=useState(0);
  const [revision,refresh]=useState(0);
  const [current,pick]=useState(selected);
  const active=current?workspace.getBlockById(current):null;
  const path:BlockSvg[]=[];
  for(let b=active;b;b=b.getSurroundParent())path.unshift(b);
  const root=active?.getRootBlock();
  if(root&&root!==path[0])path.unshift(root);
  const stacks=useMemo(()=>workspace.getTopBlocks(true).map(b=>{
    const pos=b.getRelativeToSurfaceXY();
    const size=b.getHeightWidth();
    return {id:b.id,name:label(b),x:pos.x,y:pos.y,width:size.width,height:size.height};
  }),[workspace,revision]);
  const map=useMemo(()=>{
    let left=0,right=1,top=0,bottom=1;
    for(const [index,b] of stacks.entries()){
      left=index?Math.min(left,b.x):b.x;top=index?Math.min(top,b.y):b.y;
      right=index?Math.max(right,b.x+b.width):b.x+b.width;
      bottom=index?Math.max(bottom,b.y+b.height):b.y+b.height;
    }
    const scale=Math.min(454/Math.max(1,right-left),126/Math.max(1,bottom-top));
    return stacks.map(b=>({...b,x:10+(b.x-left)*scale,y:10+(b.y-top)*scale,
      width:Math.max(5,b.width*scale),height:Math.max(5,b.height*scale)}));
  },[stacks]);
  const matches=stacks.filter(s=>s.name.toLowerCase().includes(query.trim().toLowerCase()));
  const start=page*30;
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  function jump(id:string){
    const block=workspace.getBlockById(id);
    if(!block)return;
    close();block.select();workspace.centerOnBlock(id,true);
    requestAnimationFrame(()=>{if(workspace.getBlockById(id)===block)revealBlock(workspace,block);});
  }
  return <dialog ref={dialog} className="block-picker block-overview" aria-label="Workspace map" onCancel={close}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close();}}}>
    <header><strong>Workspace map</strong><button aria-label="Close workspace map" onClick={close}>×</button></header>
    {map.length>0&&<svg viewBox="0 0 474 146" aria-hidden="true" className="stack-map">
      {map.map(b=><rect key={b.id} x={b.x} y={b.y} width={b.width} height={b.height} rx="3"
        data-selected={b.id===root?.id} onClick={()=>jump(b.id)}><title>{b.name}</title></rect>)}
    </svg>}
    {active&&<section className="stack-explain">
      <nav aria-label="Block path">{path.map(block=><button key={block.id} onClick={()=>pick(block.id)}>{label(block)}</button>)}</nav>
      <p>{active.getTooltip()||'This block belongs to the selected stack.'}</p>
      <button onClick={()=>jump(active.id)}>Show on canvas</button>
      {active.type!=='program_entry'&&<button onClick={()=>{
        active.setCollapsed(!active.isCollapsed());refresh(v=>v+1);
      }}>{active.isCollapsed()?'Expand block':'Collapse block'}</button>}
    </section>}
    <input type="search" aria-label="Find a stack" placeholder="Find a stack or function" value={query}
      onChange={e=>{search(e.target.value);go(0);}}/>
    <div className="picker-results">
      {!matches.length&&<p>{query?'No matching stacks.':'Add a block to see it on the map.'}</p>}
      {matches.slice(start,start+30).map(b=><div key={b.id} data-current={root?.id===b.id}>
        <button onClick={()=>jump(b.id)}>{b.name}</button>
        <button aria-label={'Explain '+b.name} onClick={()=>pick(b.id)}>?</button>
      </div>)}
    </div>
    <footer><button disabled={!page} onClick={()=>go(page-1)}>Previous</button>
      <small>{matches.length} stacks</small>
      <button disabled={start+30>=matches.length} onClick={()=>go(page+1)}>Next</button></footer>
  </dialog>;
}
