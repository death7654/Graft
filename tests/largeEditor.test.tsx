// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {CodeView} from '../src/components/code/CodeView';
import {BUILTIN} from '../src/languages/builtin';

it('bounds the highlighted DOM while scrolling through 100000 lines',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}));
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}});
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const lines=Array.from({length:100000},(_,i)=>({text:'print('+i+')'}));
  try {
    await act(async()=>root.render(<CodeView lang={BUILTIN[0]} files={['main.py']} lines={lines} activeLine={-1}
      onApply={()=>{}} onSelectFile={()=>{}} onSaveSource={()=>{}} warnings={[]}/>));
    expect(host.querySelectorAll('.ln').length).toBeLessThan(100);
    const ed=host.querySelector('textarea')!;
    await act(async()=>{ed.scrollTop=22*90000;ed.dispatchEvent(new Event('scroll'));});
    expect(host.querySelector('.ed-back')!.textContent).toContain('90001print(90000)');
    expect(host.querySelectorAll('.ln').length).toBeLessThan(100);
    vi.useFakeTimers();
    const change=(text:string)=>act(()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(ed,text);
      ed.dispatchEvent(new Event('input',{bubbles:true}));
    });
    const button=()=>host.querySelector<HTMLButtonElement>('button[title="Ctrl+Enter"]')!;
    change('x = 1');
    expect(button().disabled).toBe(false);
    change(' '.repeat(15000)+'\nx = 2');
    expect(button().disabled).toBe(true);
    change(' '.repeat(15000)+'\nx = 3');
    act(()=>vi.advanceTimersByTime(160));
    expect(button().disabled).toBe(false);
  } finally {
    vi.useRealTimers();
    act(()=>root.unmount());host.remove();vi.unstubAllGlobals();
  }
});
