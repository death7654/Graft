import {useEffect,useMemo,useRef,useState} from 'react';
import * as Blockly from 'blockly';
import {readShelf,searchBlocks,updateShelf,writeShelf,type BlockChoice,type Filter} from './blockSearch';
import {revealBlock} from './viewport';
import './blockPicker.css';

interface Props{
  workspace:Blockly.WorkspaceSvg;
  anchor:string|null;
  language:string;
  items:BlockChoice[];
  initial:string;
  close:()=>void;
}

type Placement='auto'|'separate'|number;
export function placementHint(choice:BlockChoice|undefined,selected:Blockly.BlockSvg|null,placement:Placement){
  if(!choice)return 'Choose a block to see how it can connect.';
  if(choice.separate)return 'This definition always starts a separate stack.';
  if(!selected||placement==='separate')return 'Starts a separate block on the canvas.';
  if(typeof placement==='number'){
    const input=selected.inputList[placement];
    if(!input?.connection||input.connection.isConnected())return 'This socket is no longer empty.';
    return 'Target: '+input.name.toLowerCase().replaceAll('_',' ')+' on '+selected.type.replaceAll('_',' ')+'. Only a compatible block can be inserted.';
  }
  if(!selected.nextConnection)return 'This block has no next connection. Starts separately.';
  if(selected.nextConnection.isConnected())return 'The next connection is occupied. Starts separately.';
  return 'Compatible statements connect below '+selected.type.replaceAll('_',' ')+'. Values start separately.';
}
// Never splice an existing chain, replace a value, or attach a definition.
export function insertChoice(ws:Blockly.WorkspaceSvg,choice:BlockChoice,anchor:string|null,placement:Placement='auto'){
  const owner=anchor?ws.getBlockById(anchor):null;
  const next=owner?.nextConnection;
  const socket=typeof placement==='number'?owner?.inputList[placement]?.connection:null;
  if(typeof placement==='number'&&!choice.separate&&(!socket||socket.isConnected()))
    throw Error('That socket is no longer empty. Choose another position.');
  const view=ws.getMetricsManager().getViewMetrics(true);
  const previous=Blockly.Events.getGroup();
  Blockly.Events.setGroup(true);
  try{
    const block=Blockly.serialization.blocks.append({...choice.state,x:view.left+56,y:view.top+64},ws,{recordUndo:true}) as Blockly.BlockSvg;
    let attached=false;
    const input=block.previousConnection;
    if(socket&&!choice.separate){
      const port=block.outputConnection??input;
      if(!port||!ws.connectionChecker.canConnect(socket,port,false)||!socket.connect(port)){
        block.dispose(false);
        throw Error('This block does not fit that socket. Choose a different block or start separately.');
      }
      attached=true;
    }else if(placement==='auto'&&!choice.separate&&next&&!next.isConnected()&&input&&ws.connectionChecker.canConnect(next,input,false)){
      attached=next.connect(input);
    }
    if(!attached){
      const at=block.getRelativeToSurfaceXY();
      let y=at.y;
      const bounds=ws.getTopBlocks(false).filter(b=>b!==block).map(b=>{
        const pos=b.getRelativeToSurfaceXY(),size=b.getHeightWidth();
        return {x:pos.x,y:pos.y,...size};
      }).filter(b=>b.x<at.x+block.width+16&&b.x+b.width+16>at.x).sort((a,b)=>a.y-b.y);
      for(const b of bounds)if(y<b.y+b.height+20&&y+block.height+20>b.y)y=b.y+b.height+20;
      if(y!==at.y)block.moveBy(0,y-at.y);
    }
    block.select();
    requestAnimationFrame(()=>{if(ws.getBlockById(block.id)===block)revealBlock(ws,block);});
  }finally{Blockly.Events.setGroup(previous||false);}
}

export function BlockPicker({workspace,anchor,language,items,initial,close}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const [placement,place]=useState<Placement>('auto');
  const [query,search]=useState(initial);
  const [filter,setFilter]=useState<Filter>('All');
  const [cursor,point]=useState(0);
  const [shelf,setShelf]=useState(()=>readShelf(language));
  const [error,report]=useState('');
  const [temporary,warn]=useState(false);
  const selected=anchor?workspace.getBlockById(anchor):null;
  const selectedType=selected?.type;
  const matches=useMemo(()=>searchBlocks(items,query,filter,shelf,selectedType),[items,query,filter,shelf,selectedType]);
  const position=Math.min(cursor,Math.max(0,matches.length-1));
  const start=Math.floor(position/10)*10;
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();input.current?.focus();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    dialog.current?.querySelector('[data-current=true]')?.scrollIntoView({block:'nearest'});
  },[position,filter,query]);
  function save(item:BlockChoice,action:'insert'|'favorite'){
    const updated=updateShelf(shelf,item.id,action);
    setShelf(updated);warn(!writeShelf(language,updated));
  }
  function add(item:BlockChoice){
    try{
      insertChoice(workspace,item,anchor,placement);
      save(item,'insert');close();
    }catch(e){report(e instanceof Error?e.message:'Could not add this block. Try the toolbox.');}
  }
  return <dialog className="block-picker" aria-label="Insert a block" ref={dialog} onCancel={close}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close();}}}>
    <header><strong>Insert a block</strong><button aria-label="Close block search" onClick={close}>×</button></header>
    <input ref={input} aria-label="Search blocks" placeholder="Try print, repeat or a function name" value={query}
      onChange={e=>{search(e.target.value);point(0);report('');}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();point(Math.max(0,Math.min(matches.length-1,position+(e.key==='ArrowDown'?1:-1))));
        }
        if(e.key==='Enter'&&matches[position]){e.preventDefault();add(matches[position]);}
      }}/>
    <nav aria-label="Block filters">{(['All','Favorites','Recent'] as const).map(f=>
      <button key={f} aria-pressed={filter===f} onClick={()=>{setFilter(f);point(0);input.current?.focus();}}>{f}</button>)}</nav>
    {selected&&<label className="picker-placement">Insert
      <select value={placement} onChange={e=>{
        const value=e.target.value;
        place(value==='auto'||value==='separate'?value:Number(value));report('');
      }}>
        <option value="auto">Below selection if possible</option>
        <option value="separate">Separate block</option>
        {selected.inputList.map((input,i)=>input.connection&&!input.connection.isConnected()&&
          <option key={i} value={i}>Into {input.name.toLowerCase().replaceAll('_',' ')||'input '+(i+1)}</option>)}
      </select></label>}
    <small aria-live="polite">{placementHint(matches[position],selected,placement)}</small>
    {temporary&&<small role="status">Storage unavailable. Favorites may not persist.</small>}
    {error&&<p role="alert">{error}</p>}
    <div className="picker-results">
      {!matches.length&&<p>{query?'No matches. Try fewer words.':filter==='Favorites'?'Use the star beside a block to save it here.':'Blocks inserted from search will appear here.'}</p>}
      {matches.slice(start,start+10).map((item,i)=>{
        const starred=shelf.favorites.includes(item.id);
        return <div key={item.id} data-current={position===start+i}>
          <button onFocus={()=>point(start+i)} onClick={()=>add(item)}><small>{item.category}</small><strong>{item.title}</strong>
            {item.description&&<span>{item.description}</span>}</button>
          <button aria-pressed={starred} aria-label={'Favorite '+item.title} onClick={()=>save(item,'favorite')}>{starred?'★':'☆'}</button>
        </div>;
      })}
    </div>
    <footer><button disabled={!start} onClick={()=>point(start-10)}>Previous</button>
      <small aria-live="polite">{matches.length?position+1:0} of {matches.length} {matches[position]?.title}</small>
      <button disabled={start+10>=matches.length} onClick={()=>point(start+10)}>Next</button>
    </footer>
  </dialog>;
}
