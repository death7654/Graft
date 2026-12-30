import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {BUILTIN} from '../src/languages/builtin';
import {grammarLoadIssue,initSyntax,grammarKind} from '../src/languages/syntax';
import {parseCode} from '../src/languages/dynamic';
import {ImportCache} from '../src/languages/importCache';
import {registerChecker} from '../src/languages/syntax';

it('refreshes an unchanged file when a checker of the same kind replaces its provider',()=>{
  const lang={...BUILTIN[0],id:'fixture',syntax:{grammar:'fixture'}};
  const file={path:'same.py',text:'print(1)',mtime:1};
  registerChecker('fixture','parser',()=>({diagnostics:[]}));
  const read=new ImportCache().reader([lang]);
  const original=read(file,lang);
  expect(original.error).toBeUndefined();
  expect(read(file,lang)).toBe(original);
  registerChecker('fixture','parser',()=>({diagnostics:[{line:1,col:1,message:'changed grammar'}]}));
  const updated=read(file,lang);
  expect(updated.error?.msg).toContain('changed grammar');
  expect(read(file,lang)).toBe(updated);
});

it('isolates incompatible binaries, reports degraded parsing and recovers on retry',async()=>{
  const python=BUILTIN.find(l=>l.id==='python')!;
  const rust=BUILTIN.find(l=>l.id==='rust')!;
  const wasm=(id:string)=>readFileSync('node_modules/tree-sitter-'+id+'/tree-sitter-'+id+'.wasm');
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  try{
    expect(await initSyntax(undefined,{python:wasm('rust'),rust:wasm('rust')})).toEqual(['rust']);
    expect(grammarKind(rust)).toBe('tree-sitter');
    expect(grammarKind(python)).toBe('unavailable');
    expect(grammarLoadIssue('python')).toContain('missing grammar nodes');
    const result=parseCode('print(1)',python,undefined,undefined,{strict_manifest:true});
    expect(result.report.diagnostics.join(' ')).toContain('missing grammar nodes');
    expect(result.error?.msg).toContain('Grammar unavailable');
    expect(await initSyntax(undefined,{python:wasm('python')})).toEqual(['python']);
    expect(grammarLoadIssue('python')).toBeUndefined();
    expect(parseCode('print(1)',python).error).toBeUndefined();
    expect(await initSyntax(undefined,{python:wasm('rust')})).toEqual([]);
    expect(grammarKind(python)).toBe('tree-sitter');
    expect(parseCode('print(1)',python).error).toBeUndefined();
  }finally{log.mockRestore();}
});
