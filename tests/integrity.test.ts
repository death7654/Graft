import {expect,it} from 'vitest';
import {validateFiles,validateProgram} from '../src/services/validateProject';
import {BUILTIN} from '../src/languages/builtin';
import {importInBatches} from '../src/languages/importProject';
import {scratchProject,scratchZip} from '../src/services/scratch';
import {readScratch} from '../src/services/readScratch';

it('rejects invalid nested expressions and unsafe originals',()=>{
  expect(()=>validateProgram([{kind:'print',id:'p',value:{k:'bin'}}] as never)).toThrow();
  expect(()=>validateFiles([{name:'main',program:[],original:{path:'../file.py',text:''}}])).toThrow();
});
it('can cancel a project conversion without emitting partial data',async()=>{
  const controller=new AbortController();
  controller.abort();
  expect(await importInBatches([{path:'a.py',text:'x=1'}],BUILTIN,undefined,controller.signal)).toBeNull();
});
it('detects damage to a stored Scratch project',async()=>{
  const {project}=scratchProject([{id:'p',kind:'print',value:{k:'num',v:1}}]);
  const data=new Uint8Array(await scratchZip(project).arrayBuffer());
  data[50]^=1;
  await expect(readScratch(new Blob([data]))).rejects.toThrow(/checksum/);
});
