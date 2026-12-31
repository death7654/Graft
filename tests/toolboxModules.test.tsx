// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {useToolboxModules} from '../src/components/blockly/ToolboxModules';
import {BUILTIN} from '../src/languages/builtin';

it('removes packages by language without changing definitions or other packages',()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  const modal=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:vi.fn()});
  const host=document.createElement('div');
  const root=createRoot(host);
  const packages=['demo','demo2'];
  function View({id}:{id:string}){
    const lang=BUILTIN.find(p=>p.id===id)!;
    const {available,visible,manage,dialog}=useToolboxModules(lang,packages);
    expect(visible.customBlocks).toBe(lang.customBlocks);
    return <><button onClick={manage}>Open</button><output>{available?.join(',')}</output>{dialog}</>;
  }
  const show=(id:string)=>act(()=>root.render(<View id={id}/>));
  const click=(selector:string)=>act(()=>host.querySelector<HTMLButtonElement>(selector)!.click());
  const output=()=>host.querySelector('output')!.textContent;
  try{
    show('python');
    click('button');
    click('[aria-label="Remove Package demo"]');
    expect(output()).toBe('demo2');
    show('rust');
    expect(output()).toBe('demo,demo2');
    show('python');
    click('[aria-label="Restore Package demo"]');
    expect(output()).toBe('demo,demo2');
  }finally{
    act(()=>root.unmount());
    localStorage.removeItem('graft.toolbox.removed.v1');
    if(modal)Object.defineProperty(HTMLDialogElement.prototype,'showModal',modal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
  }
});
