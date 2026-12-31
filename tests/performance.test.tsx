// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {BUILTIN} from '../src/languages/builtin';
import {parseLines} from '../src/languages/parser';
import {runProgram} from '../src/engine/interpreter';
import {analyzeComplexity} from '../src/analysis/complexity';
import {experiment} from '../src/analysis/experiment';
import {compareGrowth,profile,sweep} from '../src/analysis/performance';
import {Experiments} from '../src/components/lab/Experiments';

const parse=(text:string)=>parseLines(text,BUILTIN[0]).prog!;
const program=parse('n = 4\nfor i in range(n):\n    print(i)');
const linear=analyzeComplexity(program,0);
const rows=[2,4,8,16,32].map(n=>experiment(program,0,n));

it('calibrates against a varying bound without changing ordinary estimates',()=>{
  expect(analyzeComplexity(program).time).toBe('O(1)');
  expect(linear.time).toBe('O(n)');
  expect(compareGrowth(linear,rows).points).toEqual(rows.map(r=>r.count));
  expect(compareGrowth(linear,rows.map(r=>({...r,count:r.size**2}))).message).toContain('Mismatch');
  expect(compareGrowth(linear,rows.map((r,i)=>({...r,partial:i>2,truncated:i===2}))).points).toEqual([]);
  expect(compareGrowth({...linear,exp:1000},rows.map(r=>({...r,size:r.size*256}))).points).toEqual([]);
});
it('matches nested-loop measurements on held-out sizes',()=>{
  const nested=parse('n = 2\nfor i in range(n):\n    for j in range(n):\n        print(j)');
  const cost=analyzeComplexity(nested,0);
  expect(cost.degree).toBe(2);
  const trials=[2,4,8,16,32].map(n=>experiment(nested,0,n));
  expect(compareGrowth(cost,trials).points.length).toBeGreaterThanOrEqual(3);
  expect(trials.at(-1)?.truncated).toBe(true);
});
it('rejects conditional-only loop progress and mixed recursive reductions',()=>{
  expect(analyzeComplexity(parse('while n > 0:\n    if x > 0:\n        n = n - 1')).unknown).toBe(true);
  expect(analyzeComplexity(parse('def f(n):\n    if n > 0:\n        f(n - 1)\n        f(n)\nf(n)')).unknown).toBe(true);
});
it('counts recursive frames once and links the peak to its snapshot',()=>{
  const steps=runProgram(parse('def f(n):\n    if n > 0:\n        f(n - 1)\nf(3)'));
  const p=profile(steps);
  expect(p.functions[0].calls.size).toBe(4);
  expect(p.functions[0].depth).toBe(4);
  expect(p.peak).toBe(steps[p.peakAt].memory.slotsUsed);
  expect(p.blocks[0].hits).toBe(4);
});
it('cancels between sizes and reports the median',async()=>{
  const job=new AbortController();
  const times=[10,1,4];
  await sweep(job.signal,()=>({...rows[0],ms:times.shift()!}),2,r=>{
    expect(r.ms).toBe(4);job.abort();
  });
  expect(times).toHaveLength(0);
});
it('runs, pins, compares and replays through the lab controls',async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  vi.useFakeTimers();
  const host=document.createElement('div');
  const root=createRoot(host);
  const pin=vi.fn(),seek=vi.fn(),close=vi.fn();
  const props={program,lang:BUILTIN[0],input:'',steps:runProgram(program),pin,close,seek};
  const click=(text:string)=>act(()=>{Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text)!.click();});
  try{
    act(()=>root.render(<Experiments {...props}/>));
    click('Run five trials');
    await act(async()=>{await vi.runAllTimersAsync();});
    expect(host.textContent).toContain('Close fit');
    click('Pin baseline');
    act(()=>root.render(<Experiments {...props} baseline={pin.mock.calls[0][0]}/>));
    expect(host.textContent).toContain('Dotted baseline');
    act(()=>host.querySelector<HTMLButtonElement>('.perf-hit')!.click());
    expect(close).toHaveBeenCalled();
    expect(seek).toHaveBeenCalledWith(profile(props.steps).blocks[0].first);
  }finally{act(()=>root.unmount());vi.useRealTimers();}
});
