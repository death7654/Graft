import {expect,it} from 'vitest';
import * as Blockly from 'blockly';
import {ArrangeEvent} from '../src/components/blockly/arrangeStacks';

it('restores all root positions in a single layout event',()=>{
  const workspace=new Blockly.Workspace();
  try{
    const roots=Array.from({length:125},()=>workspace.newBlock('math_number'));
    const moves=roots.map((block,i)=>({
      from:{id:block.id,x:0,y:0},to:{id:block.id,x:36,y:i*100}
    }));
    const event=new ArrangeEvent(workspace,moves);
    event.run(true);
    expect(roots[124].getRelativeToSurfaceXY().y).toBe(12400);
    event.run(false);
    expect(roots.every(b=>b.getRelativeToSurfaceXY().y===0&&b.getParent()===null)).toBe(true);
    expect(()=>new ArrangeEvent(workspace,[{from:moves[0].from,to:moves[1].to}])).toThrow(/Invalid/);
  }finally{workspace.dispose();}
});
