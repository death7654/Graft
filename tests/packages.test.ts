import {beforeAll,it,expect} from 'vitest';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {BUILTIN} from '../src/languages/builtin';
import {libraryApi,extendPack} from '../src/languages/sdk';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {generate} from '../src/languages/generator';
import {completionIndex} from '../src/languages/complete';
import {dependencies,selectedLibrary,satisfiesVersion} from '../src/languages/libraries';
import {versionedFolderPackages} from '../src/services/tauriBridge';

beforeAll(async()=>{
  await loadSyntax(async url=>readFileSync(url.replace(/^\//,'')),new Set(['python','cpp','c']));
},30000);

it('uses static Python export lists and never evaluates decorators',()=>{
  const api=libraryApi('python','kit.py',[
    '__all__ = ("chosen", "_explicit")',
    '@untrusted()',
    'def chosen(a: int) -> int: return a',
    'def _explicit(): pass',
    'def other(): pass',
  ].join('\n'));
  expect(api.blocks.map(b=>b.id)).toEqual(['api_kit_chosen','api_kit__explicit']);
  expect(()=>libraryApi('python','kit.py','__all__ = load_names()\ndef hidden(): pass')).toThrow(/literal/);
});

it('extracts multiline public declarations and excludes type-only, ambiguous and optional APIs',()=>{
  const api=libraryApi('typescript','kit.d.ts',[
    '/* export function fake(): number; */',
    'declare function local(x: number): number;',
    'export {local as renamed};',
    'export declare function show(',
    '  message: string',
    '): void;',
    'export declare function maybe(x?: number): number;',
    'export declare function pick(x: number): number;',
    'export declare function pick(x: string): string;',
    'declare function hidden(): void;',
  ].join('\n'));
  expect(api.blocks.map(b=>b.id).sort()).toEqual(['api_kit_renamed','api_kit_show']);
  expect(api.blocks.find(b=>b.id==='api_kit_show')?.shape).toBe('statement');
  expect(()=>libraryApi('typescript','kit.d.ts','export function broken(: void;')).toThrow(/syntax/);
});

it('uses the final CommonJS export object and executes the generated call on a controlled fixture',()=>{
  const code='exports.old = () => 0;\nfunction twice(n){return n*2;}\nmodule.exports={twice};\nexports.hidden = () => 1;';
  const api=libraryApi('javascript','kit.cjs',code);
  expect(api.blocks.map(b=>b.id)).toEqual(['api_kit_twice']);
  const pack=extendPack(BUILTIN.find(p=>p.id==='javascript')!,api);
  const lines=generate([{kind:'print',id:'p',value:{k:'custom',block:'javascript.api_kit_twice',fields:{},
    inputs:{arg0:{k:'num',v:21}}}}],pack).lines;
  const cwd=mkdtempSync(join(tmpdir(),'graft-package-'));
  try{
    writeFileSync(join(cwd,'kit.cjs'),code);
    writeFileSync(join(cwd,'main.cjs'),lines.map(l=>l.text).join('\n'));
    expect(execFileSync(process.execPath,['main.cjs'],{cwd,encoding:'utf8'}).trim()).toBe('42');
  }finally{rmSync(cwd,{recursive:true,force:true});}
});

it('recognizes named ECMAScript exports without inspecting runtime values',()=>{
  const api=libraryApi('javascript','stats.mjs','throw Error("never run"); export const twice = x=>x*2; export async function skip(){}');
  expect(api.blocks.map(b=>b.id)).toEqual(['api_stats_twice']);
  expect(api.blocks[0].needs).toEqual(['import * as stats from "./stats.mjs";']);
});

it('preserves C++ namespaces and excludes internal linkage and class members',()=>{
  const api=libraryApi('cpp','kit.hpp','namespace kit { inline int plus(int x) {return x+1;} static int local(int x); class Hidden { int f(int x); }; }');
  expect(api.blocks.map(b=>b.code.open)).toEqual(['kit::plus({arg0})']);
  expect(libraryApi('c','kit.h','static int local(int n); int public_fn(int n);').blocks.map(b=>b.id)).toEqual(['api_kit_public_fn']);
});

it('resolves local stable releases numerically and respects caret, tilde, aliases and explicit pins',()=>{
  const versions=['@org/pkg@1.9.0','@org/pkg@1.10.1','@org/pkg@2.0.0-beta.1','@org/pkg@2.0.0'];
  expect(selectedLibrary('@org/pkg@^1.3 as kit',versions)).toBe('@org/pkg@1.10.1 as kit');
  expect(selectedLibrary('@org/pkg@~1.9',versions)).toBe('@org/pkg@1.9.0');
  expect(selectedLibrary('@org/pkg@3.0.0',versions)).toBe('@org/pkg@3.0.0');
  expect(satisfiesVersion('0.4.0','^0.3.1')).toBe(false);
  expect(satisfiesVersion('0.0.3','^0.0.2')).toBe(false);
  expect(selectedLibrary('util',['util@1.0.0-beta.1'])).toBe('util');
  const rust=BUILTIN.find(p=>p.id==='rust')!;
  const chosen=selectedLibrary('my-crate',['my-crate@1.3.0'],'rust');
  expect(dependencies([chosen],rust,new Set())).toBe('my-crate = "=1.3.0"');
  const completions=completionIndex({defs:new Map()},versions,'typescript');
  expect(completions.packages.map(p=>p.insert)).toEqual(['@org/pkg']);
});

it('uses a compatible explicit version independent of ordering and maps npm subpaths to package roots',()=>{
  const js=BUILTIN.find(l=>l.id==='javascript')!;
  const specs=['@org/pkg@^1.1','@org/pkg@1.4.3','import { sum } from "@org/pkg/math";','const f = require("node:fs");'];
  for(const list of [specs,[...specs].reverse()]){
    const warnings=new Set<string>();
    const deps=dependencies(list,js,warnings);
    expect(JSON.parse('{'+deps+'}')).toEqual({'@org/pkg':'1.4.3'});
    expect(warnings.size).toBe(0);
  }
});

it('bounds folder metadata reads and keeps mismatched packages unversioned',async()=>{
  const file=(path:string,text='',size=text.length)=>({webkitRelativePath:'app/'+path,size,text:async()=>text}) as File;
  const catalog=await versionedFolderPackages([
    file('node_modules/@a/data/package.json','{"name":"@a/data","version":"1.0.0"}'),
    file('node_modules/b/package.json','{"name":"x","version":"9.9.9"}'),
    file('node_modules/c/package.json','{"name":"c","version":"1.2.3"}',300000),
    file('lib/site-packages/thing/__init__.py'),file('lib/site-packages/Thing-1.2.0.dist-info/METADATA'),
  ]);
  expect(catalog.javascript).toEqual(['@a/data@1.0.0','b','c']);
  expect(catalog.python).toEqual(['thing@1.2.0']);
});
