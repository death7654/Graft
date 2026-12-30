import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {BUILTIN} from '../src/languages/builtin';
import {grammarLoadIssue,initSyntax,grammarKind} from '../src/languages/syntax';
import {parseCode} from '../src/languages/dynamic';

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
