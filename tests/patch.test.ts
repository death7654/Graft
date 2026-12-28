import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {BUILTIN} from '../src/languages/builtin';
import {initSyntax} from '../src/languages/syntax';
import {patchNumbers} from '../src/languages/patch';
import {parseCode} from '../src/languages/dynamic';

it('patches only the selected value and preserves CRLF, comments and Unicode',async()=>{
  await initSyntax(undefined,{python:readFileSync('node_modules/tree-sitter-python/tree-sitter-python.wasm')});
  const src='# \u2603 10\r\nscore  =  10  # note\r\nprint(score)\r\n';
  const lang=BUILTIN[0], p=parseCode(src,lang).prog!;
  const assignment=p.find(s=>s.kind==='set')!;
  expect(assignment).toBeDefined();
  assignment.value={k:'num',v:23};
  expect(patchNumbers(src,p,lang).text).toBe(src.replace('=  10','=  23'));
  expect(()=>patchNumbers(src,p.slice(0,1),lang)).toThrow();
});

it('preserves CRLF across nested expressions and renamed variables',()=>{
  const src='x   = 2 + 2\r\nprint(x)\r\n';
  const lang=BUILTIN[0], edited=parseCode('result = 2 + 8\nprint(result)',lang).prog!;
  expect(patchNumbers(src,edited,lang).text).toBe('result   = 2 + 8\r\nprint(result)\r\n');
});
it('maps template-reader spans and preserves unmatched text',()=>{
  const lang=BUILTIN.find(l=>l.id==='r')!;
  const src='# title\r\nresult  <-  3\r\nprint("first")\r\n';
  const edited=parseCode('result <- 5\nprint("second")',lang).prog!;
  const patch=patchNumbers(src,edited,lang);
  expect(patch.text).toBe('# title\r\nresult  <-  5\r\nprint("second")\r\n');
  expect(patch.patches.map(p=>p.line)).toEqual([2,3]);
});
