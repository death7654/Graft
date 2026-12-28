import {expect,it} from 'vitest';
import {occurrences,symbolIndex} from '../src/analysis/symbols';
import {traceTarget,hotspots} from '../src/analysis/trace';
import {runProgram} from '../src/engine/interpreter';
import {parseCode} from '../src/languages/parser';
import {BUILTIN} from '../src/languages/builtin';
const program=parseCode('x = 1\nwhile x < 3:\n    x = x + 1\nprint(x)',BUILTIN[0]).prog!;
it('indexes names in 10000 files and reuses unmodified file records',()=>{
  const files=Array.from({length:10000},(_,i)=>({name:'module'+i,program}));
  const index=symbolIndex(files);
  expect(index.byName.get('x')?.some(site=>site.file===9999)).toBe(true);
  expect(occurrences(program)).toBe(occurrences(program));
});
it('seeks variable changes and counts visits across the recorded trace',()=>{
  const steps=runProgram(program);
  expect(hotspots(steps)[0].count).toBe(3);
  const next=traceTarget(steps,0,'change','x');
  expect(steps[next].memory.variables[0].value).toBe('2');
  expect(traceTarget(steps,next,'out')).toBeGreaterThan(next);
  expect(traceTarget(steps,1,'over')).toBeGreaterThan(next);
});
