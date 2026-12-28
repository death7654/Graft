import {expect,it} from 'vitest';
import {compareFrames,experiment,fuzzyMatch} from '../src/analysis/experiment';
import {parseCode} from '../src/languages/parser';
import {BUILTIN} from '../src/languages/builtin';
import {runProgram} from '../src/engine/interpreter';

const program=parseCode('n = 4\nwhile n > 0:\n    print(n)\n    n = n - 1',BUILTIN[0]).prog!;
it('runs bounded trials without modifying editor blocks',()=>{
  const snapshot=structuredClone(program);
  expect(experiment(program,0,8).count).toBeGreaterThan(experiment(program,0,4).count);
  expect(experiment(program,0,2048).truncated).toBe(true);
  expect(program).toEqual(snapshot);
});
it('compares recorded variables in either direction',()=>{
  const steps=runProgram(program);
  expect(compareFrames(steps[0],steps.at(-1)!)[0]).toMatchObject({before:'4',after:'0'});
  expect(compareFrames(steps.at(-1)!,steps[0])[0]).toMatchObject({before:'0',after:'4'});
});
it('matches subsequences in command names',()=>{
  expect(fuzzyMatch('compare languages','cmlg')).toBe(true);
  expect(fuzzyMatch('compare languages','ggg')).toBe(false);
});

import {generate} from '../src/languages/generator';
it.each(BUILTIN.map(l=>l.id))('preserves seeded arithmetic through %s generation and import',id=>{
  let seed=1729;
  const next=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)%100;
  const lang=BUILTIN.find(l=>l.id===id)!;
  for(let i=0;i<40;i++){
    const a=next(),b=next(),c=next();
    const original=parseCode('x = '+a+' + '+b+' * '+c+'\nprint(x)',BUILTIN[0]).prog!;
    const code=generate(original,lang).lines.map(l=>l.text).join('\n');
    const recovered=parseCode(code,lang).prog!;
    expect(runProgram(recovered).at(-1)?.output,code).toEqual([String(a+b*c)]);
  }
});
