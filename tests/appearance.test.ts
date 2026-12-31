// @vitest-environment jsdom
import {afterEach,expect,it} from 'vitest';
import {defaults,parsePreferences} from '../src/components/layout/Appearance';
import {readLayout,initial} from '../src/components/layout/Geometry';
import {THEMES} from '../src/themes';

afterEach(()=>localStorage.clear());
it('accepts every theme and only persists known properties',()=>{
  for(const theme of ['system',...THEMES.map(t=>t.id)]){
    const settings={...defaults,theme,fontSize:24,blockScale:150,accent:'#c0ffee'};
    expect(parsePreferences({...settings,unknown:1})).toEqual(settings);
  }
});
it('rejects unsafe or broken appearance files without applying partial changes',()=>{
  for(const patch of [{fontSize:'20'},{blockScale:1000},{theme:'other'},{font:'url(x)'},{accent:'red;display:none'},{compact:'yes'},{reducedMotion:1}]){
    expect(()=>parsePreferences({...defaults,...patch})).toThrow();
  }
});
it('recovers corrupt layout state without loading off-screen dividers',()=>{
  for(const value of ['{',JSON.stringify({...initial,width:-1}),JSON.stringify({...initial,split:2}),JSON.stringify({...initial,display:'x'})]){
    localStorage.setItem('graft-layout-v1',value);
    expect(readLayout()).toEqual(initial);
  }
  const saved={...initial,width:320,split:.75,swapped:true,display:'code',output:false};
  localStorage.setItem('graft-layout-v1',JSON.stringify(saved));
  expect(readLayout()).toEqual(saved);
});
