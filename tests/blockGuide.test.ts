import {beforeAll,it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {setCustomIndex,simLookup} from '../src/languages/customInfo';
import {parseCode} from '../src/languages/parser';
import {runProgram} from '../src/engine/interpreter';

beforeAll(async()=>{
  setCustomIndex(BUILTIN);
  await loadSyntax(url=>readFile(url.replace(/^\//,'')));
},20000);
import {walkStmts} from '../src/types/ast';
const answers:Record<string,string[]>={python:['4','10'],c:['8'],cpp:['5'],java:['7'],csharp:['7'],
  javascript:['0','1'],typescript:['8'],rust:['4'],lua:['7'],ruby:['0','1','2'],r:['7']};
it.each(BUILTIN.filter(p=>p.id in answers))('teaches an executable $id block',lang=>{
  const guides=lang.customBlocks!.filter(b=>b.lesson);
  expect(guides.length).toBeGreaterThan(0);
  for(const block of guides){
    const result=parseCode(block.lesson!.source,lang);
    expect(result.error).toBeUndefined();
    const keys:string[]=[];
    walkStmts(result.prog!,s=>{if(s.kind==='custom')keys.push(s.block);});
    expect(keys).toContain(lang.id+'.'+block.id);
    const trace=runProgram(result.prog!,400,simLookup);
    expect(trace.some(s=>/Skipped|not simulated/.test(s.label))).toBe(false);
    expect(trace.at(-1)?.output).toEqual(answers[lang.id]);
  }
});

import {designBlock} from '../src/languages/sdk';
import {generate} from '../src/languages/generator';
import {validatePack} from '../src/languages/pack';

it('keeps simulator templates local to their language and round trips them',()=>{
  const python=BUILTIN.find(p=>p.id==='python')!;
  let pack=designBlock(python,'record_score','Record','statement','{name} = int({value})','',{simulation:'assign'});
  pack=designBlock(pack,'announce','Announce','statement','announce({value})','',{simulation:'print',tooltip:'Print a score'});
  const other=designBlock(BUILTIN.find(p=>p.id==='lua')!,'announce','Say','statement','say({value})');
  setCustomIndex([pack,other]);
  try{
    expect(simLookup('lua.announce')?.nativeOnly).toBe(true);
    const source='score = int(5)\nannounce(score)';
    const {prog}=parseCode(source,pack);
    expect(prog?.map(s=>s.kind==='custom'?s.block:s.kind)).toEqual(['python.record_score','python.announce']);
    expect(runProgram(prog!,400,simLookup).at(-1)?.output).toEqual(['5']);
    expect(generate(prog!,pack).lines.map(l=>l.text).join('\n')).toContain(source);
  }finally{setCustomIndex(BUILTIN);}
});
it('rejects misleading slot layouts and incomplete lessons',()=>{
  const pack=BUILTIN[0];
  expect(()=>designBlock(pack,'bad','Bad','statement','send({x})','',{simulation:'print'})).toThrow('exactly');
  const customBlocks=pack.customBlocks!.map(b=>({...b,lesson:{title:'Missing'}}));
  expect(validatePack({...pack,customBlocks}).errors.join()).toContain('lesson.source');
});

it('runs designed loops with an editable index and nested statements',()=>{
  const pack=designBlock(BUILTIN.find(p=>p.id==='python')!,'count_up','Count','container',
    'for {index} in range(0, {count}):','',{simulation:'times'});
  setCustomIndex([pack]);
  try{
    const {prog}=parseCode('for j in range(0, 3):\n    print(j)',pack);
    expect(prog?.[0]).toMatchObject({kind:'custom',block:'python.count_up'});
    expect(runProgram(prog!,400,simLookup).at(-1)?.output).toEqual(['0','1','2']);
  }finally{setCustomIndex(BUILTIN);}
});
