import { it,expect } from 'vitest';
import { scratchProject,scratchZip } from '../src/services/scratch';
import { readScratch,scratchProgram } from '../src/services/readScratch';
import { runProgram } from '../src/engine/interpreter';
import { parseCode } from '../src/languages/parser';
import { BUILTIN } from '../src/languages/builtin';

const src = 'x = 1\nwhile x < 4:\n    print(x * 2)\n    x = x + 1\nif x == 4:\n    print("done")\nelse:\n    print("oops")';
const prog = parseCode(src,BUILTIN[0]).prog!;
it('keeps output across the Scratch archive and checks block ownership',async()=>{
  const {project} = scratchProject(prog);
  const blocks = project.targets[0].blocks;
  for (const [id,b] of Object.entries(blocks)) {
    if (b.next) expect(blocks[b.next].parent).toBe(id);
    for (const [,v] of Object.values(b.inputs)) if (typeof v==='string') expect(blocks[v].parent).toBe(id);
  }
  const result = await readScratch(scratchZip(project));
  expect(runProgram(result).at(-1)?.output).toEqual(['2','4','6','done']);
});
it('rejects unsupported programs instead of losing code',()=>{
  expect(()=>scratchProject([...prog,{id:'f',kind:'invoke',name:'work',args:[]}])).toThrow(/invoke/);
  const {project} = scratchProject(prog);
  project.targets[0].blocks.b2.next='b2';
  expect(()=>scratchProgram(project)).toThrow();
});
it('rejects malformed archives',async()=>{
  await expect(readScratch(new Blob(['x']))).rejects.toThrow(/ZIP/);
});

it('lowers constant ranges without changing the last counter value',async()=>{
  const p=parseCode('for i in range(1, 4):\n    print(i)\nprint(i)',BUILTIN[0]).prog!;
  const {project}=scratchProject(p);
  expect(runProgram(await readScratch(scratchZip(project))).at(-1)?.output).toEqual(['1','2','3','3']);
});

import {openScratch} from '../src/services/readScratch';
it('preserves original stage scripts, IDs, monitors and binary assets when merging',async()=>{
  const {project}=scratchProject(prog);
  const original=await openScratch(scratchZip(project));
  const merged=await openScratch(await original.append(project));
  expect(merged.scripts).toHaveLength(2);
  expect(merged.project.targets[0].blocks.b1).toEqual(project.targets[0].blocks.b1);
  expect(merged.project.monitors.map(m=>m.params.LIST)).toEqual(['Output','Output 2']);
  expect(merged.project.targets[0].costumes).toEqual(project.targets[0].costumes);
  expect(original.scripts).toHaveLength(1);
  expect(()=>scratchProgram(merged.project)).toThrow(/Choose/);
  for(const i of [0,1]) expect(runProgram(scratchProgram(merged.project,i)).at(-1)?.output).toEqual(['2','4','6','done']);
});
