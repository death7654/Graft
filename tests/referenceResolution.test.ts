import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {BUILTIN} from '../src/languages/builtin';
import {importProject} from '../src/languages/importProject';

beforeAll(async()=>{
  await loadSyntax(async url=>new Uint8Array(await readFile(url.replace(/^\//,''))),new Set(['typescript','javascript']));
},30000);

function references(text:string,extra:{path:string;text:string}[]=[]){
  const result=importProject([{path:'src/main.ts',text},...extra],BUILTIN)!;
  return Object.fromEntries(result.references.filter(r=>r.path==='src/main.ts').map(r=>[r.name,r.resolution]));
}

it('resolves destructuring, callback parameters and later declarations inside their scope',()=>{
  expect(references([
    'function work(cb:()=>void){',
    'const [value,setValue]=useState(0); const {refresh:go}=controller;',
    'cb(); setValue(2); go(); later(); function later(){} }',
    'missing(); Error("message"); structuredClone({});'
  ].join('\n'))).toMatchObject({cb:'local',setValue:'local',go:'local',later:'local',
    missing:'missing',Error:'stdlib',structuredClone:'stdlib'});
});

it('does not leak a callback or nested function into a sibling',()=>{
  expect(references('function a(cb:()=>void){function nested(){} } function b(){cb();nested();}'))
    .toMatchObject({cb:'missing',nested:'missing'});
});

it('uses runtime exports, ignores type-only imports and recognizes directory entry points',()=>{
  const result=references([
    "import run, {lookup as search, type Phantom, data, absent} from './lib';",
    "import * as js from '../scripts/index.mjs'; import external from 'pkg';",
    'run(); search(); data.map(); absent(); Phantom(); js.build(); external();'
  ].join('\n'),[
    {path:'src/lib/index.ts',text:'export default function run(){} export const data=[]; function find(){} export {find as lookup};'},
    {path:'scripts/index.mjs',text:'export function build(){}'},
    {path:'src/pkg.ts',text:'export const other=1;'}
  ]);
  expect(result).toMatchObject({run:'imported',search:'imported','data.map':'imported',
    absent:'missing',Phantom:'missing','js.build':'imported',external:'external'});
});

it('follows literal dynamic aliases across cyclic JS and TS barrels without forwarding default',()=>{
  const result=references([
    "const api=await import('./barrel');",
    "async function run(){const {build:compile}=await import('./barrel'); compile();}",
    'api.build(); api.default(); api.absent();'
  ].join('\n'),[
    {path:'src/barrel.ts',text:"export * from './bridge.mjs'; export * from './leaf';"},
    {path:'src/bridge.mjs',text:"export * from './barrel'; export * from './leaf';"},
    {path:'src/leaf.ts',text:'export function build(){} export default function entry(){}'}
  ]);
  expect(result).toMatchObject({'api.build':'imported',compile:'imported','api.default':'missing','api.absent':'missing'});
});

it('treats conflicting wildcard names as unknown and prefers explicit exports',()=>{
  const result=references("import {clash,ok} from './all'; clash(); ok();",[
    {path:'src/all.ts',text:"export * from './a'; export * from './b'; export function ok(){}"},
    ...['a','b'].map(id=>({path:'src/'+id+'.ts',text:'export function clash(){} export function ok(){}'}))
  ]);
  expect(result).toMatchObject({clash:'unknown',ok:'imported'});
});

it('reads top-level JavaScript dynamic imports and does not follow computed specifiers',()=>{
  const project=importProject([
    {path:'src/app.mjs',text:"const {build:go}=await import('./barrel.mjs'); go(); const other=await import(path); other.run();"},
    {path:'src/barrel.mjs',text:"export * from './lib.mjs';"},
    {path:'src/lib.mjs',text:'export function build(){}'}
  ],BUILTIN)!;
  const app=project.reports.find(r=>r.normalized_path==='src/app.mjs')!;
  expect(app.imports).toEqual([{local:'go',remote:'build',source:'./barrel.mjs'}]);
  expect(project.references.find(r=>r.name==='go')?.resolution).toBe('imported');
});

it('does not guess between dynamic aliases in unrelated scopes',()=>{
  expect(references("async function a(){const m=await import('./a');m.go()} async function b(){const m=await import('./b');m.go()}",
    [{path:'src/a.ts',text:'export function go(){}'}])).toMatchObject({'m.go':'unknown'});
});
