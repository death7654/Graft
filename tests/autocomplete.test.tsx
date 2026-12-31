// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {BUILTIN} from '../src/languages/builtin';
import {completionIndex,suggest} from '../src/languages/complete';
import {resolveModules} from '../src/languages/project';
import {CodeView} from '../src/components/code/CodeView';

const pack=(id:string)=>BUILTIN.find(l=>l.id===id)!;
const graph=resolveModules([{name:'app',program:[]},{name:'helpers',program:
  ['scale','scan'].map(name=>({kind:'function' as const,id:name,name,params:['x'],body:[]}))}],0);
const search=(text:string,id='python',caret=text.length)=>suggest(text,caret,pack(id),false,
  completionIndex(graph,['numpy','@scope/data','my-crate@1.0.0'],id));

it('completes across files and replaces the whole token without doubling parentheses',()=>{
  expect(search('sca').items[0]).toMatchObject({insert:'scale()',detail:'(x) - helpers',cursor:6});
  const middle=search('scaXX(42)','python',3);
  expect([middle.start,middle.end,middle.items[0].insert]).toEqual([0,5,'scale']);
  expect(search('def measure(x):\n    pass\nmea').items[0].insert).toBe('measure()');
});
it('uses package syntax and receiver context',()=>{
  expect(search('from nu').items[0].insert).toBe('numpy');
  expect(search("import x from '@scope/d",'typescript').items[0].insert).toBe('@scope/data');
  expect(search('use my_','rust').items[0].insert).toBe('my_crate');
  expect(search('Vec::n','rust').items[0].insert).toBe('new()');
  expect(search('obj.read()\nobj.r').items[0].insert).toBe('read()');
  expect(search('x = enumer').items[0].insert).toBe('enumerate()');
  expect(search('# sca').items).toEqual([]);
  expect(search('x = "sca').items).toEqual([]);
});
it('opens on input and supports keyboard selection, dismissal and manual triggering',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('matchMedia',()=>({addEventListener(){},removeEventListener(){}}));
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  try{
    await act(async()=>root.render(<CodeView lang={pack('python')} files={['test.py']} lines={[]} activeLine={-1}
      completions={completionIndex(graph,['numpy'],'python')} warnings={[]} onApply={()=>{}} onSaveSource={()=>{}} onSelectFile={()=>{}}/>));
    const input=host.querySelector('textarea')!;
    const type=async(value:string)=>act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    const key=async(key:string,ctrlKey=false)=>act(async()=>{
      input.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey}));
    });
    await type('sca');
    expect(host.querySelector('[role=option]')?.textContent).toContain('scale');
    await key('ArrowDown');
    await key('Tab');
    expect(input.value).toBe('scan()');
    await type('import nu');
    await key('Escape');
    expect(host.querySelector('[role=listbox]')).toBeNull();
    await key(' ',true);
    await key('Enter');
    expect(input.value).toBe('import numpy');
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
import {position,serverSuggestions,hoverText} from '../src/languages/editorLsp';
import * as bridge from '../src/services/tauriBridge';

it('uses UTF-16 positions and refuses compound edits, snippets and unrelated ranges',()=>{
  const text='a\n😀.co';
  expect(position(text,text.length)).toEqual({line:1,character:5});
  const range={start:{line:1,character:3},end:{line:1,character:5}};
  const items=[{label:' count',textEdit:{range,newText:'count'}},{label:'count'},
    {label:'other',textEdit:{range:{...range,start:range.end},newText:'other'}},
    {label:'command',command:{}},{label:'complex',additionalTextEdits:[{}]},{label:'snippet',insertTextFormat:2}];
  expect(serverSuggestions({items},text,5,7,7,[]).items.map(s=>s.insert)).toEqual(['count']);
  expect(hoverText({contents:['symbol',{value:'int'}]})).toBe('symbol\nint');
});
it('inserts server names with Tab and ignores dismissed server results',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('matchMedia',()=>({addEventListener(){},removeEventListener(){}}));
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  vi.spyOn(bridge,'editorServer').mockReturnValue('clangd');
  let finish!:(value:unknown)=>void;
  const query=vi.spyOn(bridge,'editorLsp').mockResolvedValueOnce([{label:'count'}])
    .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  try{
    await act(async()=>root.render(<CodeView lang={pack('cpp')} files={['test.cpp']} lines={[]} activeLine={-1}
      warnings={[]} onApply={()=>{}} onSaveSource={()=>{}} onSelectFile={()=>{}}/>));
    const input=host.querySelector('textarea')!;
    const key=async(key:string)=>act(async()=>{
      input.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey:key===' ',altKey:key===' '}));
    });
    await key(' ');
    expect(query).toHaveBeenCalledWith('cpp','',0,0,false);
    await key('Tab');
    expect(input.value).toBe('count');
    await key('F1');
    await key('Escape');
    await act(async()=>finish({contents:'obsolete'}));
    expect(host.textContent).not.toContain('obsolete');
  }finally{
    await act(async()=>root.unmount());
    host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();
  }
});
