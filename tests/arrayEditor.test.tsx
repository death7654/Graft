// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeAll,it,expect,vi} from 'vitest';
import * as Blockly from 'blockly';
import {BUILTIN} from '../src/languages/builtin';
import {registerPacks} from '../src/components/blockly/customBlocks';
import {ArrayEditor} from '../src/components/blockly/ArrayEditor';
import {toProgram} from '../src/components/blockly/BlocklyPane';

beforeAll(()=>{
  registerPacks(BUILTIN);
  HTMLDialogElement.prototype.showModal=vi.fn();
  HTMLDialogElement.prototype.close=vi.fn();
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
});

async function edit(id:string,run:(host:HTMLElement,block:Blockly.Block,close:()=>void)=>Promise<void>){
  const ws=new Blockly.Workspace();
  const host=document.createElement('div');
  const root=createRoot(host);
  try{
    const block=ws.newBlock('cb_'+id+'__nested_array');
    await vi.waitFor(()=>expect(ws.getUndoStack().some(event=>event.type===Blockly.Events.BLOCK_CREATE)).toBe(true));
    ws.clearUndo();
    const close=vi.fn();
    act(()=>root.render(<ArrayEditor block={block} current={()=>true} close={close}/>));
    await run(host,block,close);
  }finally{
    act(()=>root.unmount());
    ws.dispose();
  }
}
function type(el:HTMLInputElement|HTMLTextAreaElement,value:string){
  act(()=>{
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')!.set!.call(el,value);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
}
it('commits multiple cells as one undoable change and reloads the program',()=>edit('rust',async(host,b,close)=>{
  const ws=b.workspace;
  type(host.querySelector('input')!,'-7');
  act(()=>host.querySelectorAll('section button')[1]!.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  type(host.querySelector('input')!,'9');
  expect(host.querySelector('pre')!.textContent).toContain('vec![-7, 2]');
  expect(b.getFieldValue('items')).toBe('[[1,2],[3,4]]');
  act(()=>host.querySelector<HTMLButtonElement>('footer button:last-child')!.click());
  expect(close).toHaveBeenCalledOnce();
  await vi.waitFor(()=>expect(ws.getUndoStack().some(event=>event.type===Blockly.Events.BLOCK_CHANGE)).toBe(true));
  ws.undo(false);
  expect(b.getFieldValue('items')).toBe('[[1,2],[3,4]]');
  ws.undo(true);
  const saved=Blockly.serialization.workspaces.save(ws);
  const restored=new Blockly.Workspace();
  try{
    Blockly.serialization.workspaces.load(saved,restored);
    expect(toProgram(restored)[0]).toMatchObject({block:'rust.nested_array',fields:{items:'[[-7,2],[9,4]]'}});
  }finally{restored.dispose();}
}));
it('blocks invalid C shapes and keeps cancelled drafts private',()=>edit('c',async(host,b,close)=>{
  const apply=host.querySelector<HTMLButtonElement>('footer button:last-child')!;
  type(host.querySelector('input')!,'2147483648');
  expect(apply.disabled).toBe(true);
  type(host.querySelector('input')!,'0');
  type(host.querySelector('textarea')!,'[[1],[2,3]]');
  expect(apply.disabled).toBe(true);
  act(()=>host.querySelector<HTMLButtonElement>('footer button')!.click());
  expect(close).toHaveBeenCalledOnce();
  expect(b.getFieldValue('items')).toBe('[[1,2],[3,4]]');
}));
it('teaches one-based R indexing and bounds large previews',()=>edit('r',async(host)=>{
  type(host.querySelector('textarea')!,JSON.stringify([[Array(1000).fill(0)]]));
  expect(host.textContent).toContain('grid[[1]][[1]][[1]]');
  expect(host.querySelectorAll('input')).toHaveLength(8);
}));
