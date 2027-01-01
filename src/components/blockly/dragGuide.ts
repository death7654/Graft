import * as Blockly from 'blockly';

type Target={connection:Blockly.Connection;label:string};
const grid=64;
const cell=(x:number,y:number)=>Math.floor(x/grid)+','+Math.floor(y/grid);

// Blockly owns snapping. Read nearby sockets to explain the drag without
// forcing a connection or changing the graph.
export function observeDrag(ws:Blockly.WorkspaceSvg,tip:HTMLElement){
  let frame=0;
  function clear(){
    cancelAnimationFrame(frame);
    tip.hidden=true;tip.textContent='';
  }
  function listener(event:Blockly.Events.Abstract){
    if(event.type!==Blockly.Events.BLOCK_DRAG)return;
    clear();
    const drag=event as Blockly.Events.BlockDrag;
    const block=drag.blockId?ws.getBlockById(drag.blockId):null;
    if(!drag.isStart||!block)return;
    const port=block.outputConnection??block.previousConnection;
    const display=(text:string,compatible=false)=>{
      if(tip.textContent!==text)tip.textContent=text;
      tip.dataset.compatible=String(compatible);
      tip.hidden=false;
    };
    if(!port){
      display('This block starts its own stack.');
      return;
    }
    const nearby=new Map<string,Target[]>();
    const ignored=new Set((drag.blocks??block.getDescendants(false)).map(b=>b.id));
    function include(connection:Blockly.Connection|null,label:string){
      if(!connection)return;
      const key=cell(connection.x,connection.y);
      let list=nearby.get(key);
      if(!list){list=[];nearby.set(key,list);}
      list.push({connection,label});
    }
    for(const b of ws.getAllBlocks(false)){
      if(ignored.has(b.id)||b.isInsertionMarker()||b.isShadow()||!b.rendered)continue;
      include(b.nextConnection,'next instruction');
      if(!b.isCollapsed())for(const input of b.inputList)
        include(input.connection,input.name.toLowerCase().replaceAll('_',' ')||'input');
    }
    const fallback=block.outputConnection?'Move the value to a matching input.':'Move below an instruction or into a loop.';
    function update(){
      if(!block||!port||ws.getBlockById(block.id)!==block){clear();return;}
      const pos=block.getRelativeToSurfaceXY(),offset=port.getOffsetInBlock();
      const x=pos.x+offset.x,y=pos.y+offset.y;
      let nearest:Target|undefined,distance=Math.min(grid,34/ws.scale);
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
        const list=nearby.get(cell(x+i*grid,y+j*grid));
        if(!list)continue;
        for(const candidate of list){
          const d=Math.hypot(x-candidate.connection.x,y-candidate.connection.y);
          if(d<distance){nearest=candidate;distance=d;}
        }
      }
      if(!nearest)display(fallback);
      else{
        const {connection,label}=nearest;
        const allowed=ws.connectionChecker.canConnect(connection,port,false);
        if(!allowed)display('Different block shape. Try another input.');
        else if(connection.isConnected()&&!connection.targetBlock()?.isShadow())
          display('Occupied '+label+'. Check the snap preview before dropping.');
        else display('Fits here · '+label,true);
      }
      frame=requestAnimationFrame(update);
    }
    frame=requestAnimationFrame(update);
  }
  ws.addChangeListener(listener);
  return ()=>{clear();ws.removeChangeListener(listener);};
}
