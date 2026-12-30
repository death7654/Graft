// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import * as Blockly from 'blockly';
import {useLanguagePacks} from '../src/hooks/useLanguagePacks';
import {packStore} from '../src/services/tauriBridge';
import lua from '../examples/language-packs/lua.json';

const file=(id:string)=>({name:id+'.json',text:JSON.stringify({...lua,id})});
const rootForTest=()=>{
  let api!:ReturnType<typeof useLanguagePacks>;
  function Harness(){api=useLanguagePacks();return null;}
  const root=createRoot(document.createElement('div'));
  return {mount:async()=>{await act(async()=>{root.render(<Harness/>);});},
    api:()=>api,close:()=>act(()=>root.unmount())};
};
afterEach(()=>{vi.restoreAllMocks();localStorage.removeItem('graft-packs');});

it('validates the entire selection before publishing or writing',async()=>{
  const view=rootForTest();
  try{
    await view.mount();
    const save=vi.spyOn(packStore,'saveAll');
    for(const bad of [{name:'invalid.json',text:'{'},file('alpha'),file('ALPHA')]){
      const result=await view.api().install([file('alpha'),bad]);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.installed).toEqual([]);
    }
    expect(save).not.toHaveBeenCalled();
    expect(view.api().isUser('alpha')).toBe(false);
  }finally{view.close();}
});

it('keeps the previous browser catalog on quota failure and allows retry',async()=>{
  const view=rootForTest();
  try{
    await view.mount();
    await act(async()=>{await view.api().install([file('alpha')]);});
    expect(view.api().isUser('alpha')).toBe(true);
    const original=localStorage.getItem('graft-packs');
    vi.spyOn(Storage.prototype,'setItem').mockImplementationOnce(()=>{throw Error('quota exhausted');});
    const result=await view.api().install([file('beta'),file('gamma')]);
    expect(result.errors.join(' ')).toContain('quota exhausted');
    expect(localStorage.getItem('graft-packs')).toBe(original);
    expect(view.api().isUser('beta')).toBe(false);
    expect(Blockly.Blocks.graft_install_probe).toBeUndefined();
    await act(async()=>{await view.api().install([file('beta'),file('gamma')]);});
    expect(view.api().isUser('gamma')).toBe(true);
  }finally{view.close();}
});

it('rejects colliding Blockly type names before saving',async()=>{
  const view=rootForTest();
  try{
    await view.mount();
    const result=await view.api().install([file('test-pack'),file('test_pack')]);
    expect(result.errors.join(' ')).toContain('Duplicate Blockly type');
    expect(localStorage.getItem('graft-packs')).toBeNull();
    expect(Blockly.Blocks.graft_install_probe).toBeUndefined();
  }finally{view.close();}
});

it('bounds untrusted pack files before staging or saving a batch',async()=>{
  const view=rootForTest();
  try{
    await view.mount();
    const save=vi.spyOn(packStore,'saveAll');
    for(const text of ['x'.repeat(2*1024*1024+1),'['.repeat(40)+'0'+']'.repeat(40),
      JSON.stringify({...lua,customBlocks:Array(513).fill({})}),
      JSON.stringify({...lua,skip:['a'.repeat(513)]})]){
      const result=await view.api().install([file('alpha'),{name:'bad.json',text}]);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.installed).toEqual([]);
    }
    expect(save).not.toHaveBeenCalled();
    expect(Blockly.Blocks.graft_install_probe).toBeUndefined();
  }finally{view.close();}
});

it('isolates damaged and conflicting saved packs on startup',async()=>{
  localStorage.setItem('graft-packs',JSON.stringify({
    bad:'{',first:file('test-pack').text,collision:file('test_pack').text,valid:file('independent').text
  }));
  const view=rootForTest();
  try{
    await view.mount();
    expect(view.api().problems).toHaveLength(2);
    expect(view.api().isUser('test-pack')).toBe(true);
    expect(view.api().isUser('test_pack')).toBe(false);
    expect(view.api().isUser('independent')).toBe(true);
  }finally{view.close();}
});
