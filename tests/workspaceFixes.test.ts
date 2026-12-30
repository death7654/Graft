import {expect,it} from 'vitest';
import {revealAxis,frameWorkspace} from '../src/components/blockly/viewport';
import {reviewSource} from '../src/languages/patch';
import {BUILTIN} from '../src/languages/builtin';
import {parseCode} from '../src/languages/parser';

it('keeps a visible block still and anchors oversized functions at the leading edge',()=>{
  expect(revealAxis(50,100,-10,300)).toBe(-10);
  expect(revealAxis(500,170,0,300)).toBe(-394);
  expect(revealAxis(500,800,-700,300)).toBe(-476);
  expect(revealAxis(0,80,-70,300)).toBe(24);
});
it('waits for a visible viewport and frames a newly loaded stack',()=>{
  const seen:string[]=[];
  const metrics={viewWidth:0,viewHeight:200};
  const workspace={getMetrics:()=>metrics,getTopBlocks:()=>[{width:60,height:50,getRelativeToSurfaceXY:()=>({x:32,y:32})}],
    zoomToFit:()=>seen.push('fit'),scrollX:-90,scrollY:0,scale:1,scroll:()=>seen.push('pan')};
  const frame=()=>frameWorkspace(workspace as unknown as Parameters<typeof frameWorkspace>[0]);
  expect(frame()).toBe(false);
  metrics.viewWidth=300;
  expect(frame()).toBe(true);
  expect(seen).toEqual(['fit','pan']);
});
it('reviews structural edits and translated copies without replacing the original',()=>{
  const py=BUILTIN.find(l=>l.id==='python')!;
  const rust=BUILTIN.find(l=>l.id==='rust')!;
  const text='print(1)\nprint(2)';
  const edited=parseCode(text,py).prog!;
  const original={path:'src/example.py',text:'print(1)'};
  const lines=text.split('\n').map(text=>({text}));
  const plan=reviewSource(original,edited,py,py,lines);
  expect(plan.generated?.original).toBe('print(1)');
  expect(plan.text).toBe(text);
  const translated=reviewSource({path:'src/example.rs',text:'fn main() {}'},edited,rust,py,lines);
  expect(translated.generated?.filename).toBe('generated-example.py');
  expect(translated.generated?.reason).toContain('Rust');
  expect(translated.text).toBe(text);
});
