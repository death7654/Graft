import {expect,it,vi} from 'vitest';
import type {WorkspaceSvg} from 'blockly';
import {saveCamera,restoreCamera} from '../src/components/blockly/viewport';

function workspace(width:number,height:number){
  return {
    scale:1,scrollX:-40,scrollY:-60,
    getMetrics:()=>({viewWidth:width,viewHeight:height}),
    setScale:vi.fn(),scroll:vi.fn(),
    getTopBlocks:()=>[{getRelativeToSurfaceXY:()=>({x:120,y:120}),getHeightWidth:()=>({width:60,height:50})}]
  };
}
it('keeps the same canvas center across a resized pane without sharing it with other files',()=>{
  const from=workspace(400,300),to=workspace(600,400);
  saveCamera(from as unknown as WorkspaceSvg,'camera-test-one');
  expect(restoreCamera(to as unknown as WorkspaceSvg,'camera-test-two')).toBe(false);
  expect(restoreCamera(to as unknown as WorkspaceSvg,'camera-test-one')).toBe(true);
  expect(to.scroll).toHaveBeenCalledWith(60,-10);
});
it('ignores hidden panes when recording a view',()=>{
  const hidden=workspace(0,0);
  saveCamera(hidden as unknown as WorkspaceSvg,'camera-test-hidden');
  expect(restoreCamera(workspace(500,300) as unknown as WorkspaceSvg,'camera-test-hidden')).toBe(false);
});
