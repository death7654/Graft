import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {parseCode} from '../src/languages/parser';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {generate} from '../src/languages/generator';
import {setCustomIndex,simLookup} from '../src/languages/customInfo';
import {parseRows,readRows,renderRows} from '../src/languages/nestedArray';
import {runProgram} from '../src/engine/interpreter';
import type {Stmt} from '../src/types';

beforeAll(async()=>{
  await loadSyntax(url=>readFile(url.replace(/^\//,'')));
  setCustomIndex(BUILTIN);
},30000);
for(const lang of BUILTIN)it('round-trips nested integer rows and reads a cell in '+lang.id,()=>{
  const fields={name:'grid',items:'[[1,-2],[3,4]]'};
  const program:Stmt[]=[
    {id:'a',kind:'custom',block:lang.id+'.nested_array',fields,inputs:{},bodies:{}},
    {id:'b',kind:'print',value:{k:'idx',a:{k:'idx',a:{k:'var',n:'grid'},b:{k:'num',v:0}},b:{k:'num',v:1}}}
  ];
  const source=generate(program,lang,{hasMain:true}).lines.map(l=>l.text).join('\n');
  const parsed=parseCode(source,lang);
  expect(parsed.error,source).toBeUndefined();
  expect(parsed.prog,source).toContainEqual(expect.objectContaining({block:lang.id+'.nested_array',fields:expect.objectContaining(fields)}));
  const steps=runProgram(parsed.prog!,400,simLookup,[],false,undefined,undefined,lang.collections);
  expect(steps.at(-1)?.output,source).toEqual(['-2']);
});
it.each(['javascript','typescript'])('keeps const in %s',id=>{
  const lang=BUILTIN.find(l=>l.id===id)!;
  const source='const grid = [[1], [2]];';
  const stmt=parseRows(id,source,'a')!;
  expect(generate([stmt],lang).lines.map(l=>l.text)).toContain(source);
});
it('accepts ragged vectors while rejecting unsupported data and invalid C dimensions',()=>{
  expect(readRows('[[1],[],[2,3]]').rectangular).toBe(false);
  expect(()=>renderRows('c','matrix','[[1],[2,3]]')).toThrow('rectangular');
  expect(parseRows('c','int a[2][3] = {{1,2},{3,4}};','a')).toBeUndefined();
  expect(parseRows('python','a = [[read()], [2]]','a')).toBeUndefined();
  for(const invalid of ['[[1],2]','[1,2]','[[1.5]]','[[2147483648]]','['.repeat(33)+'1'+']'.repeat(33)])
    expect(()=>readRows(invalid)).toThrow();
});
