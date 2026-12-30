// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {PatchPreview} from '../src/components/project/PatchPreview';
import {reviewSource} from '../src/languages/patch';
import {BUILTIN} from '../src/languages/builtin';

it('locks both export actions when an open source review becomes stale',()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  HTMLDialogElement.prototype.showModal=vi.fn();
  const host=document.createElement('div');
  const root=createRoot(host);
  const lang=BUILTIN.find(p=>p.id==='python')!;
  const plan=reviewSource({path:'a.py',text:'print(1)\n'},[
    {kind:'print',id:'p',value:{k:'num',v:1}}
  ],lang,lang,[]);
  const close=vi.fn(),archive=vi.fn();
  const render=(stale:boolean)=>act(()=>root.render(<PatchPreview {...{plan,stale,archive,close}}/>));
  try{
    render(false);
    const buttons=Array.from(host.querySelectorAll('button')).filter(b=>b.textContent?.startsWith('Export'));
    expect(buttons).toHaveLength(2);
    expect(buttons.every(b=>!b.disabled)).toBe(true);
    render(true);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('workspace changed');
    for(const button of buttons){
      expect(button.disabled).toBe(true);
      button.click();
    }
    expect(archive).not.toHaveBeenCalled();
    host.querySelector('button')!.click();
    expect(close).toHaveBeenCalledOnce();
  }finally{act(()=>root.unmount());}
});
