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
