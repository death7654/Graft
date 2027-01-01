// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {RunnerPanel} from '../src/components/runner/RunnerPanel';
import {installedRuntimeTools,runNative,onDebugPause,debugStep,type DebugPause} from '../src/services/tauriBridge';

vi.mock('../src/services/tauriBridge',()=>({
  onDebugPause:vi.fn(),debugStep:vi.fn(),canRunNative:()=>true,installedRuntimeTools:vi.fn(),runNative:vi.fn(),
  onRunOutput:vi.fn(),stopNative:vi.fn()
}));

const host=document.createElement('div');
const mount=()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const root=createRoot(host);
  document.body.appendChild(host);
  act(()=>root.render(<RunnerPanel langId="c" entry="main.c" lines={[{text:'int main(void){}'}]}
    sources={[]} extra={[]} stdin="" onStdin={()=>{}} onError={()=>{}}/>));
  return ()=>act(()=>root.unmount());
};
const find=()=>act(async()=>{
  Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Find installed tools')!.click();
});
afterEach(()=>{
  host.remove();
  localStorage.removeItem('graft-runner-c');
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('requires explicit tool selection and fresh approval before running',async()=>{
  const path='C:\\Program Files\\LLVM\\bin\\clang.exe';
  vi.mocked(installedRuntimeTools).mockResolvedValue([['clang',path],['ruby','ruby.exe']]);
  const close=mount();
  try{
    const approval=host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1];
    act(()=>approval.click());
    await find();
    expect(installedRuntimeTools).toHaveBeenCalledWith('c');
    expect(approval.checked).toBe(true);
    expect(localStorage.getItem('graft-runner-c')).toBeNull();
    const tools=host.querySelectorAll('select')[1];
    expect(tools.options).toHaveLength(2);
    act(()=>{tools.value=path;tools.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(JSON.parse(localStorage.getItem('graft-runner-c')!)).toMatchObject({
      command:path,compiled:true,libs:'',flags:'-std=c99 -Wall -O2'
    });
    expect(approval.checked).toBe(false);
    expect(runNative).not.toHaveBeenCalled();
  }finally{close();}
});

it('allows retry without losing a custom command after discovery fails',async()=>{
  const saved=JSON.stringify({command:'custom-tool'});
  localStorage.setItem('graft-runner-c',saved);
  vi.mocked(installedRuntimeTools).mockRejectedValueOnce(Error('Unavailable')).mockResolvedValueOnce([]);
  const close=mount();
  try{
    await find();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Unavailable');
    await find();
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(host.querySelector('[role=status]')?.textContent).toContain('No matching tools');
    expect(localStorage.getItem('graft-runner-c')).toBe(saved);
    expect(runNative).not.toHaveBeenCalled();
  }finally{close();}
});

it('requires fresh trust for debug changes and resumes only the current stop',async()=>{
  localStorage.setItem('graft-runner-c',JSON.stringify({command:'clang'}));
  const close=mount();
  let pause!:(s:DebugPause)=>void;
  let finish!:()=>void;
  const off=vi.fn();
  vi.mocked(onDebugPause).mockImplementation(async cb=>{pause=cb;return off;});
  vi.mocked(runNative).mockImplementation(()=>new Promise(resolve=>{finish=()=>resolve({stage:'run',code:0,stdout:'',stderr:''});}));
  try{
    const approval=host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1];
    act(()=>approval.click());
    const points=host.querySelector<HTMLInputElement>('input[placeholder^="e.g. 4"]')!;
    act(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(points,'1');
      points.dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(approval.checked).toBe(false);
    act(()=>approval.click());
    const click=(text:string)=>act(async()=>{Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!.click();});
    await click('Compile and debug');
    const debug=vi.mocked(runNative).mock.calls[0][0].debug!;
    expect(debug.lines).toEqual([1]);
    const snapshot={session:debug.session,ticket:12,reason:'breakpoint',frames:[{line:1,name:'main'}],locals:[{name:'x',value:'41'}]};
    act(()=>pause({...snapshot,session:'old'}));
    expect(host.textContent).not.toContain('x = 41');
    act(()=>pause(snapshot));
    expect(host.textContent).toContain('x = 41');
    await click('Step over');
    expect(debugStep).toHaveBeenCalledWith(12,'next');
    await act(async()=>finish());
    expect(off).toHaveBeenCalled();
  }finally{close();}
});

it('requires new approval for container mode and never retries a failed container on the host',async()=>{
  const close=mount();
  vi.mocked(runNative).mockRejectedValueOnce(Error('Docker unavailable'));
  try{
    const approval=host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1];
    const mode=host.querySelector<HTMLSelectElement>('option[value=docker]')!.parentElement as HTMLSelectElement;
    const button=Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Compile and run')!;
    act(()=>approval.click());
    act(()=>{mode.value='docker';mode.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(approval.checked).toBe(false);
    act(()=>approval.click());
    expect(button.disabled).toBe(true);
    const input=host.querySelector<HTMLInputElement>('input[placeholder*="python:"]')!;
    act(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'gcc:14');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(approval.checked).toBe(false);
    act(()=>approval.click());
    await act(async()=>button.click());
    expect(runNative).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runNative).mock.calls[0][0]).toMatchObject({containerImage:'gcc:14',command:'gcc'});
    expect(host.textContent).toContain('Docker unavailable');
    expect(approval.checked).toBe(false);
    expect(mode.value).toBe('docker');
  }finally{close();}
});
