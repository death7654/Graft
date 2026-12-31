import {it,expect} from 'vitest';
import {sameOutput,diagnosticLine,breakpointLines} from '../src/components/runner/runtime';
import {runProgram} from '../src/engine/interpreter';

it('compares decimal output without coercing blank lines or large integers',()=>{
  expect(sameOutput('4.0\r\n2e-3\n','4\n0.002')).toBe(true);
  for(const [a,b] of [['1\n\n','1'],['9007199254740992','9007199254740993'],['0x10','16'],['1e999','9'],[' a','a']])
    expect(sameOutput(a,b)).toBe(false);
});
it('maps diagnostics for the selected entry including paths and punctuation',()=>{
  expect(diagnosticLine('src/a+b.cpp','helper.cpp:1: error\nC:\\dir\\src\\a+b.cpp:9:3: error')).toBe(9);
  expect(diagnosticLine('script.py','File "script.py", line 1\nFile "script.py", line 8')).toBe(8);
  expect(diagnosticLine('x.c','otherx.c:23: error')).toBeUndefined();
  expect(diagnosticLine('main.c','main.c(12,3): error')).toBe(12);
});
it('validates breakpoint locations and removes duplicates',()=>{
  expect(breakpointLines('1,2,1','a\nb')).toEqual([1,2]);
  for(const text of ['0','3','1.1','1,','NaN'])expect(breakpointLines(text,'a\nb')).toEqual([]);
});
it('uses language remainder signs and reports zero divisors',()=>{
  const calc=(language:string,op:'/'|'%',v:number)=>runProgram([{kind:'print',id:'p',
    value:{k:'bin',op,a:{k:'num',v:-5},b:{k:'num',v}}}],400,undefined,[],false,undefined,undefined,undefined,undefined,language).at(-1)?.output;
  for(const id of ['python','lua','ruby','r'])expect(calc(id,'%',3)).toEqual(['1']);
  for(const id of ['cpp','c','java','javascript','rust'])expect(calc(id,'%',3)).toEqual(['-2']);
  expect(()=>calc('cpp','/',0)).toThrow(/zero/);
  expect(()=>calc('cpp','%',0)).toThrow(/zero/);
});
