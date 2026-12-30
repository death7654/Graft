// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {RunnerPanel} from '../src/components/runner/RunnerPanel';
import {installedRuntimeTools,runNative} from '../src/services/tauriBridge';

vi.mock('../src/services/tauriBridge',()=>({
  canRunNative:()=>true,installedRuntimeTools:vi.fn(),runNative:vi.fn(),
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
