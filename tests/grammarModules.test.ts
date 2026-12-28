import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {checkSyntax,grammarKind} from '../src/languages/syntax';
import {loadSyntax,providers} from '../src/languages/syntaxAssets';
import {parseCode} from '../src/languages/dynamic';
import {generate} from '../src/languages/generator';
import {importInBatches} from '../src/languages/importProject';
const pack=(id:string)=>BUILTIN.find(l=>l.id===id)!;

beforeAll(async()=>{
  const read=(url:string)=>readFile(url.replace(/^\//,''));
  await loadSyntax(read,new Set(['r']));
  expect(grammarKind(pack('r'))).not.toBe('unavailable');
  expect(grammarKind(pack('typescript'))).toBe('unavailable');
  await Promise.all([loadSyntax(read),loadSyntax(read,new Set(['cpp']))]);
},20000);
it('discovers the built-in providers and rejects duplicate local assets',()=>{
  for(const l of BUILTIN) {
    const expected=l.id==='typescript'?'compiler':'tree-sitter';
    expect([expected,...(['java','csharp','ruby','r'].includes(l.id)&&!process.env.GRAFT_REQUIRE_GRAMMARS?['structural','parser']:[])]).toContain(grammarKind(l));
  }
  expect(()=>providers({'./modules/demo/grammar.ts':{wasm:'asset'}},{'./modules/other/demo.wasm':'other'})).toThrow('duplicate');
});
it.each([
  ['ruby','unless x\n  puts("end")',1],
  ['ruby','puts("ok")\nend',2],
  ['r','x <- 1\n3 -> # target',2],
  ['r','x <- c(1, 3]',1],
  ['typescript','let n: number = 1;\nconst other: = n;',2],
  ['java','class A {\n for (int x in items) {}\n}',2],
  ['csharp','foreach (int x : items) {}',1],
] as const)('checks %s syntax before template conversion %s',(id,source,line)=>{
  const lang=pack(id);
  const issue=checkSyntax(source,lang.syntax)[0];
  expect(issue.line).toBe(line);
  expect(parseCode(source,lang).error).toMatchObject({line,msg:expect.stringContaining(issue.message)});
});
it.each([
  ['r','5 -> x # ]\nprint("-> #")'],
  ['ruby','unless x\n puts("end") # end\nend'],
  ['typescript','interface T { x: number }\nconst a: T = {x:1};'],
  ['java','class A { /* ] */ String s = "}"; }'],
  ['csharp','class A { string s = @"x""}"; }'],
])('ignores literal contents in %s',(id,source)=>{
  expect(checkSyntax(source,pack(id).syntax)).toEqual([]);
});
it('uses the selected grammar for another pack ID and keeps failed imports as text',async()=>{
  const custom={...pack('r'),id:'vector',fileExtension:'vec'};
  expect(grammarKind(custom)).toBe(grammarKind(pack('r')));
  const result=await importInBatches([{path:'a.vec',text:'5 -> x # test'},{path:'b.vec',text:'x <-'}],[custom]);
  expect(result?.files).toHaveLength(1);
  expect(result?.other[0]).toMatchObject({path:'b.vec',text:'x <-',reason:expect.stringContaining('Syntax error')});
});
it.each(BUILTIN.map(l=>l.id))('checks generated %s without changing the reader',id=>{
  const lang=pack(id);
  const text=generate([{id:'n',kind:'set',name:'x',value:{k:'num',v:5}},{id:'p',kind:'print',value:{k:'var',n:'x'}}],lang).lines.map(l=>l.text).join('\n');
  expect(checkSyntax(text,lang.syntax),text).toEqual([]);
  expect(parseCode(text,lang).error,text).toBeUndefined();
});

import {validatePack} from '../src/languages/pack';
it('lets derived packs unwrap their own entry point and validate syntax options',()=>{
  const python=pack('python');
  const derived={...python,syntax:{grammar:'python',bodyNodes:['block'],entryHeads:['def run(']}};
  const text='def run():\n    print(7)';
  expect(parseCode(text,derived).prog?.[0].kind).toBe('print');
  expect(parseCode(text,python).prog?.[0].kind).toBe('function');
  for(const bad of [{bodyNodes:[true]},{entryHeads:[' ']},{indentation:'yes'},{rules:[{node:'x',within:[3],message:'bad'}]}]){
    expect(validatePack({...derived,syntax:{...derived.syntax,...bad}}).errors.length).toBeGreaterThan(0);
  }
});
