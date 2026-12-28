import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {initSyntax} from '../src/languages/syntax';
import {extendPack,pythonApi} from '../src/languages/sdk';
import {BUILTIN} from '../src/languages/builtin';
import {generate} from '../src/languages/generator';
import {parseCode} from '../src/languages/parser';
it('discovers public Python APIs statically and generates imports and calls',async()=>{
  await initSyntax(undefined,{python:readFileSync('node_modules/tree-sitter-python/tree-sitter-python.wasm')});
  const api=pythonApi('raise RuntimeError()\ndef plus(x: int, y: int) -> int:\n    return x+y\ndef _secret(): pass\ndef skip(x=1): pass','maths');
  expect(api.blocks).toHaveLength(1);
  expect(()=>extendPack(BUILTIN[1],api)).toThrow();
  const pack=extendPack(BUILTIN[0],api);
  const parsed=parseCode('print(maths.plus(2, 3))',pack);
  expect(parsed.prog?.[0]).toMatchObject({kind:'print',value:{k:'custom',block:'python.api_maths_plus'}});
  expect(generate(parsed.prog!,pack).lines.map(l=>l.text)).toEqual(expect.arrayContaining(['import maths','print(maths.plus(2, 3))']));
});

import {libraryApi} from '../src/languages/sdk';
it.each([
  ['c','stats.h','int total(int x, int y);','total(2, 3)'],
  ['cpp','stats.hpp','double total(double x, double y);','total(2, 3)'],
  ['typescript','stats.d.ts','export declare function total(x: number, y: number): number;','stats.total(2, 3)'],
  ['javascript','stats.js','throw Error("never execute"); exports.total = (x,y) => x+y;','stats.total(2, 3)']
])('inspects %s library declarations without running them',async(id,file,code,call)=>{
  if(id!=='typescript')await initSyntax(undefined,{[id]:readFileSync('node_modules/tree-sitter-'+id+'/tree-sitter-'+id+'.wasm')});
  const api=libraryApi(id,file,code),pack=extendPack(BUILTIN.find(l=>l.id===id)!,api);
  expect(api.blocks).toHaveLength(1);
  const output=generate([{kind:'print',id:'p',value:{k:'custom',block:id+'.api_stats_total',fields:{},inputs:{arg0:{k:'num',v:2},arg1:{k:'num',v:3}}}}],pack);
  expect(output.lines.map(l=>l.text).join('\n')).toContain(call);
});

import {designBlock} from '../src/languages/sdk';
it('adds reusable custom inputs and containers without modifying the installed language',()=>{
  const base=BUILTIN[0];
  const first=designBlock(base,'draw_point','Draw','statement','point({x}, {x})');
  const second=designBlock(first,'guard_if','Guard','container','if {condition}:');
  expect(base.categories.some(c=>c.id==='designed')).toBe(false);
  expect(second.categories.find(c=>c.id==='designed')?.blocks).toEqual(['draw_point','guard_if']);
  expect(second.customBlocks?.find(b=>b.id==='draw_point')?.args).toHaveLength(1);
  expect(second.customBlocks?.find(b=>b.id==='guard_if')?.args?.[1].kind).toBe('body');
  expect(()=>designBlock(first,'draw_point','Duplicate','value','1')).toThrow();
});
