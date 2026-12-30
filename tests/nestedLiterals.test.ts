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
import {patchSource,reviewSource} from '../src/languages/patch';

for(const lang of BUILTIN)it('reviews individual array cells in '+lang.id,()=>{
  const fields={name:'grid2',items:'[[2,-2],[2,2]]'};
  const program:Stmt[]=[{id:'array',kind:'custom',block:lang.id+'.nested_array',fields,inputs:{},bodies:{}}];
  const source=generate(program,lang,{hasMain:true}).lines.map(l=>l.text).join('\r\n')+'\r\n';
  const edited=parseCode(source,lang).prog!;
  const array=edited.find(s=>s.kind==='custom'&&s.block===lang.id+'.nested_array');
  if(array?.kind!=='custom')throw Error(source);
  array.fields.items='[[2,17],[-31,2]]';
  const result=reviewSource({text:source,path:'sample.'+lang.id},edited,lang,lang,generate(edited,lang,{hasMain:true}).lines);
  expect(result.generated,source).toBeUndefined();
  expect(result.patches.map(p=>[p.original,p.replacement])).toEqual([['-2','17'],['2','-31']]);
  expect(result.text).toBe(source.replace('-2','17').replace(/(17\D*?)2/,'$1'+'-31'));
});

it('preserves formatting and comments and supports a same-count reshape',()=>{
  const lang=BUILTIN.find(p=>p.id==='python')!;
  const source='# 2 \u2603\r\ngrid2  = [[2, 2], [ 2,2 ]]  # 2\r\n';
  const edited=parseCode(source,lang).prog!;
  const array=edited.find(s=>s.kind==='custom');
  if(array?.kind!=='custom')throw Error(source);
  array.fields.items='[[2,2],[-42,2]]';
  expect(patchSource(source,edited,lang).text).toBe(source.replace('[ 2,','[ -42,'));
  array.fields.items='[[2],[2,2,2]]';
  expect(patchSource(source,edited,lang).text).toBe(source.replace('[[2, 2], [ 2,2 ]]','[[2], [2, 2,2 ]]'));
});

for(const lang of BUILTIN)it('synchronizes resized and retyped arrays in '+lang.id,()=>{
  const fields={name:'grid2',items:'[[1,2],[3,4]]'};
  const program:Stmt[]=[{id:'array',kind:'custom',block:lang.id+'.nested_array',fields,inputs:{},bodies:{}}];
  const source=generate(program,lang,{hasMain:true}).lines.map(l=>l.text).join('\r\n')+'\r\n';
  const edited=parseCode(source,lang).prog!;
  const array=edited.find(s=>s.kind==='custom'&&s.block===lang.id+'.nested_array');
  if(array?.kind!=='custom')throw Error(source);
  const original=renderRows(lang.id,'grid2',fields.items);
  for(const items of ['[[1,2,3],[3,4,5]]','[[1]]','[[[1,2]],[[3,4]]]']){
    array.fields.items=items;
    const review=reviewSource({text:source,path:'sample.'+lang.id},edited,lang,lang,generate(edited,lang,{hasMain:true}).lines);
    expect(review.generated,source).toBeUndefined();
    expect(review.text).toBe(source.replace(original,renderRows(lang.id,'grid2',items)));
    for(const p of review.patches)expect(source.slice(p.start,p.end)).toBe(p.original);
  }
});

it('keeps inferred Rust types and refuses invalid C dimensions',()=>{
  const rust=BUILTIN.find(l=>l.id==='rust')!;
  const source='let mut grid = vec![vec![1]]; // keep\r\n';
  const edited=parseCode(source,rust).prog!;
  const array=edited.find(s=>s.kind==='custom');
  if(array?.kind!=='custom')throw Error(source);
  array.fields.items='[[[1]]]';
  expect(patchSource(source,edited,rust).text).toBe(source.replace('vec![1]','vec![vec![1]]'));
  const c=BUILTIN.find(l=>l.id==='c')!;
  const input='int grid[2][1] = {{1}, {2}};';
  const invalid=parseCode(input,c).prog!;
  const grid=invalid.find(s=>s.kind==='custom');
  if(grid?.kind!=='custom')throw Error(input);
  grid.fields.items='[[1],[2,3]]';
  expect(()=>patchSource(input,invalid,c)).toThrow(/rectangular/);
});

for(const lang of BUILTIN)it('maps multiline array cells to physical source lines in '+lang.id,()=>{
  const fields={name:'grid',items:'[[1],[2]]'};
  const program:Stmt[]=[{id:'array',kind:'custom',block:lang.id+'.nested_array',fields,inputs:{},bodies:{}}];
  const original=renderRows(lang.id,'grid',fields.items);
  const multiline=original.replace(', ',',\r\n        ');
  const source=generate(program,lang,{hasMain:true}).lines.map(l=>l.text).join('\r\n').replace(original,multiline)+'\r\n';
  expect(source).toContain(multiline);
  const edited=parseCode(source,lang).prog!;
  const array=edited?.find(s=>s.kind==='custom'&&s.block===lang.id+'.nested_array');
  if(array?.kind!=='custom')throw Error(source);
  array.fields.items='[[1],[-42]]';
  const result=patchSource(source,edited,lang);
  const start=source.indexOf('2',source.indexOf(',\r\n        '));
  expect(result.text).toBe(source.slice(0,start)+'-42'+source.slice(start+1));
  expect(result.patches).toMatchObject([{start,line:source.slice(0,start).split('\n').length,
    column:start-source.lastIndexOf('\n',start),original:'2',replacement:'-42'}]);
});

it('keeps comment numbers opaque during multiline edits and declines destructive reshapes',()=>{
  const lang=BUILTIN.find(l=>l.id==='python')!;
  const source='grid = [\r\n    [1], # 2 and 999 \u2603\r\n    [2]\r\n]\r\nprint(3)\r\n';
  const edited=parseCode(source,lang).prog!;
  const array=edited.find(s=>s.kind==='custom');
  if(array?.kind!=='custom')throw Error(source);
  array.fields.items='[[8],[4]]';
  expect(patchSource(source,edited,lang).text).toBe(source.replace('[1]','[8]').replace('[2]','[4]'));
  array.fields.items='[[1],[2,3]]';
  expect(patchSource(source,edited,lang).text).toBe(source.replace('[2]','[2, 3]'));
  array.fields.items='[[7]]';
  expect(()=>patchSource(source,edited,lang)).toThrow(/comment or line break/);
});
