import {expect,it,beforeAll} from 'vitest';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {nativeTool} from './nativeTools';
import {BUILTIN} from '../src/languages/builtin';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {importProject} from '../src/languages/importProject';
import {buildProject,entryOf} from '../src/languages/project';
import {nativeInputs,sourceTree} from '../src/languages/sourceTree';

const cpp=BUILTIN.find(l=>l.id==='cpp')!;
const compiler=nativeTool('cpp');
beforeAll(async()=>{await loadSyntax(async url=>readFileSync(url.replace(/^\//,'')));});
function fixture(){
  return importProject([
    {path:'demo/include/value.hpp',text:'#pragma once\n#include "detail/base.hpp"\ninline int answer() { return BASE; }'},
    {path:'demo/include/detail/base.hpp',text:'#define BASE 42'},
    {path:'demo/src/local.hpp',text:'int localValue() { return 42; }'},
    {path:'demo/src/start.cpp',text:'#include "value.hpp"\n#include "local.hpp"\nint main() { return answer() - localValue(); }'},
  ],BUILTIN,cpp)!;
}
it('uses the actual entry language when helper files are the majority',()=>{
  const project=importProject([
    {path:'main.py',text:'print("helper")'},
    {path:'tools.py',text:'def helper():\n    return 42'},
    {path:'app.cpp',text:'int main(int argc, char **argv) { return 0; }'},
  ],BUILTIN)!;
  expect(project.language).toBe('cpp');
  expect(project.files[project.active]).toMatchObject({name:'app',entry:true,hasMain:true});
});
it('selects the sole main while browsing headers and respects explicit pins',()=>{
  const {files,active}=fixture();
  expect(files[active]).toMatchObject({name:'start',hasMain:true});
  expect(entryOf(files,0,true)).toBe(active);
  expect(entryOf([...files,files[active]],0,true)).toBe(0);
  files[1].entry=true;
  expect(entryOf(files,0,true)).toBe(1);
});
it.skipIf(!compiler).each(['generated','original'])('compiles %s C++ with nested headers',{timeout:30000},mode=>{
  const {files,active,other}=fixture();
  const sources=sourceTree(files,other);
  const original=files[active].original!.path;
  const selected=mode==='original'?sources.find(s=>s.path==='src/start.cpp'):undefined;
  const {outputs}=buildProject(files,active,cpp,'import');
  const extra=outputs.slice(1).map(o=>({name:o.name,content:o.lines.map(l=>l.text).join('\n')}));
  const {attachments,flags}=nativeInputs('cpp',sources,original,selected,extra);
  const code=selected?.text??outputs[0].lines.map(l=>l.text).join('\n');
  expect(code).toContain('#include "value.hpp"');
  expect(code.match(/\bmain\s*\(/g)).toHaveLength(1);
  const name=selected?.path??outputs[0].name;
  const cwd=mkdtempSync(join(tmpdir(),'graft-headers-'));
  try{
    for(const f of [...attachments,{name,content:code}]){
      const dest=join(cwd,f.name);
      mkdirSync(dirname(dest),{recursive:true});
      writeFileSync(dest,f.content);
    }
    const exe=join(cwd,'test.exe');
    execFileSync(compiler!,[...flags,name,...attachments.filter(f=>f.name.endsWith('.cpp')).map(f=>f.name),'-o',exe],{cwd});
    execFileSync(exe,[],{cwd});
  }finally{rmSync(cwd,{recursive:true,force:true});}
});

import {chooseEntry} from '../src/languages/startPoint';
import {prepareWorkspace} from '../src/services/openWorkspace';
import type {Stmt} from '../src/types';

it.skipIf(!compiler)('compiles a generated C++ namespace header with two overloads',{timeout:30000},()=>{
  const main:Stmt[]=[
    {kind:'print',id:'one',value:{k:'call',name:'tools::value',args:[]}},
    {kind:'print',id:'two',value:{k:'call',name:'tools::value',args:[{k:'num',v:9}]}},
  ];
  const namespace:Stmt={kind:'custom',id:'namespace',block:'cpp.namespace',fields:{space:'tools'},inputs:{},
    bodies:{body:[
      {kind:'function',name:'value',id:'zero',params:[],body:[{kind:'return',id:'five',value:{k:'num',v:5}}]},
      {kind:'function',name:'value',id:'single',params:['n'],body:[{kind:'return',id:'arg',value:{k:'var',n:'n'}}]},
    ]}};
  const {outputs}=buildProject([{name:'app',program:main,hasMain:true},{name:'tools',program:[namespace]}],0,cpp,'import');
  const cwd=mkdtempSync(join(tmpdir(),'graft-namespace-'));
  try{
    const units:string[]=[];
    for(const output of outputs){
      if(!/\.(cpp|h)$/.test(output.name))continue;
      const path=join(cwd,output.name);
      mkdirSync(dirname(path),{recursive:true});
      writeFileSync(path,output.lines.map(row=>row.text).join('\n'));
      if(output.name.endsWith('.cpp'))units.push(path);
    }
    expect(units).toHaveLength(2);
    const exe=join(cwd,'namespace-test.exe');
    execFileSync(compiler!,[...units,'-o',exe],{cwd});
    expect(execFileSync(exe,[],{cwd,encoding:'utf8'}).trim().split(/\s+/)).toEqual(['5','9']);
  }finally{rmSync(cwd,{recursive:true,force:true});}
});

it('keeps multiple executables automatic until a target is selected and saved',()=>{
  const project=importProject([
    {path:'demo/a.cpp',text:'int main() { return 1; }'},
    {path:'demo/b.cpp',text:'int main() { return 2; }'},
    {path:'demo/helper.cpp',text:'int helper() { return 3; }'},
  ],BUILTIN)!;
  const {files}=project;
  expect(files.filter(f=>f.hasMain)).toHaveLength(2);
  expect(files.some(f=>f.entry)).toBe(false);
  expect(entryOf(files,1,true)).toBe(1);
  expect(entryOf(files,2,true)).toBe(2);
  const pinned=chooseEntry(files,1);
  expect(pinned[1].program).toBe(files[1].program);
  const reopen=(selected:typeof files)=>prepareWorkspace(JSON.stringify({files:selected,active:2}),
    {name:'demo',language:'cpp',mode:'import'},['cpp']);
  const restored=reopen(pinned);
  expect(entryOf(restored.files,restored.active,true)).toBe(1);
  expect(restored.files[2].hasMain).toBe(false);
  expect(()=>reopen(pinned.map(f=>({...f,entry:f.hasMain})))).toThrow(/Multiple build targets/);
  expect(()=>chooseEntry(files,8)).toThrow(/no longer available/);
  expect(()=>chooseEntry(pinned,1,'helper')).toThrow(/already has/);
  expect(()=>chooseEntry(files,2,'missing')).toThrow(/unique function/);
});
import {importedEntry} from '../src/languages/sourceTree';

it.skipIf(!compiler)('links nested packages with mixed C++ sources and transitive headers',{timeout:30000},()=>{
  const files=[
    {path:'app/src/main.cpp',text:'#include <maths/sum.hpp>\nint main(){return sum()!=42;}'},
    {path:'packages/math library/public/maths/sum.hpp',text:'#include "base.hh"\nint sum();'},
    {path:'packages/core/internal/base.hh',text:'#include <config/number.hxx>\nint base();'},
    {path:'packages/constants/include/config/number.hxx',text:'#define VALUE 41'},
    {path:'packages/core/base.cc',text:'#include "base.hh"\nint base(){return VALUE;}'},
    {path:'packages/math library/sum.cxx',text:'#include <maths/sum.hpp>\nint sum(){return base()+1;}'},
  ];
  const selected=importedEntry('cpp',files,'demo/app/src/main.cpp');
  expect(selected).toBe(files[0]);
  const {attachments,flags}=nativeInputs('cpp',files,undefined,selected,[]);
  const cwd=mkdtempSync(join(tmpdir(),'graft-nested-'));
  try{
    for(const f of files){
      mkdirSync(dirname(join(cwd,f.path)),{recursive:true});
      writeFileSync(join(cwd,f.path),f.text);
    }
    const exe=join(cwd,'out.exe');
    const units=attachments.filter(f=>/\.(cc|cpp|cxx)$/.test(f.name));
    execFileSync(compiler!,[...flags,selected!.path,...units.map(f=>f.name),'-o',exe],{cwd});
    execFileSync(exe,[],{cwd});
  }finally{rmSync(cwd,{recursive:true,force:true});}
});

it('does not guess between duplicate private headers',()=>{
  const main={path:'main.c',text:'#include "config.h"'};
  const files=[main,...['a','b'].map(dir=>({path:dir+'/config.h',text:''}))];
  expect(nativeInputs('c',files,undefined,main,[]).flags).toEqual(['-I','.']);
});
