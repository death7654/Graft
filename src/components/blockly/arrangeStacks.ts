import * as Blockly from 'blockly';

type Place={id:string;x:number;y:number};
type Move={from:Place;to:Place};
function valid(position:Place){
  return position&&typeof position.id==='string'&&Number.isFinite(position.x)&&Number.isFinite(position.y);
}

// One history entry for the entire layout, even when the number of stacks
// exceeds Blockly's undo limit. Only move roots, never disconnect a block.
export class ArrangeEvent extends Blockly.Events.Abstract {
  override type='graft_arrange';
  override isBlank=false;
  constructor(private canvas:Blockly.Workspace,private moves:Move[]){
    super();
    if(!Array.isArray(moves)||moves.some(m=>!valid(m?.from)||!valid(m?.to)||m.from.id!==m.to.id))
      throw Error('Invalid saved layout');
    this.workspaceId=canvas.id;
    this.group='';
    this.recordUndo=true;
  }
  save(){return {type:this.type,moves:this.moves};}
  override run(forward:boolean){
    const roots=this.moves.map(m=>this.canvas.getBlockById(m.from.id));
    if(roots.some(b=>!b||b.getParent()))return;
    roots.forEach((block,i)=>{
      if(!block)return;
      const dest=forward?this.moves[i].to:this.moves[i].from;
      const pos=block.getRelativeToSurfaceXY();
      block.moveBy(dest.x-pos.x,dest.y-pos.y);
    });
  }
}

export function arrangeStacks(canvas:Blockly.WorkspaceSvg){
  // Graft decodes top-level statements in visual order. A multi-column
  // layout can change that order, so keep a single, evenly spaced column.
  const roots=canvas.getTopBlocks(true);
  if(!roots.length||roots.some(b=>b.isInsertionMarker()))return false;
  let y=36;
  const moves:Move[]=roots.map(block=>{
    const pos=block.getRelativeToSurfaceXY();
    const from={id:block.id,x:pos.x,y:pos.y};
    const to={id:block.id,x:36,y};
    y+=Math.ceil(block.getHeightWidth().height)+42;
    return {from,to};
  });
  if(moves.every(m=>m.from.x===m.to.x&&m.from.y===m.to.y))return false;
  const event=new ArrangeEvent(canvas,moves);
  Blockly.Events.disable();
  try{event.run(true);}finally{Blockly.Events.enable();}
  Blockly.Events.fire(event);
  return true;
}
