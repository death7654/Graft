import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { initSyntax, treeOf } from '../src/languages/syntax';
import { parseCode } from '../src/languages/parser';
import { BUILTIN } from '../src/languages/builtin';

it('loads a grammar under a module-defined name and checks syntax before conversion', async () => {
  const grammar = 'module_python';
  await initSyntax(undefined, { [grammar]: readFileSync('node_modules/tree-sitter-python/tree-sitter-python.wasm') });
  const l = { ...BUILTIN[0], syntax: { grammar } };
  const tree = treeOf('print(1)', l.syntax);
  expect(tree).toBeTruthy();
  tree?.delete();
  expect(parseCode('print(', l).error?.msg).toContain('Syntax error');
  expect(parseCode('print(1)', l).prog?.[0].kind).toBe('print');
  expect(parseCode('class A:\n    pass', l).prog?.[0].kind).toBe('custom');
});

it('accepts generated Lua loop control in the bundled grammar', async () => {
  const lua = BUILTIN.find(l => l.id === 'lua')!;
  await initSyntax(undefined, { lua: readFileSync('node_modules/@tree-sitter-grammars/tree-sitter-lua/tree-sitter-lua.wasm') });
  const code = 'while x do\n    goto graft_continue\n::graft_continue:: end';
  const tree = treeOf(code, lua.syntax);
  expect(tree?.rootNode.hasError).toBe(false);
  tree?.delete();
  expect(parseCode(code, lua).error).toBeUndefined();
});

it.each([
  ['python', 'with_file', 'with open("notes") as file:\n    print(1)'],
  ['cpp', 'range_for', 'int main() { for (const auto& item : items) { count++; } }'],
  ['c', 'struct_def', 'struct Point { int x; };'],
  ['javascript', 'new_set', 'const items = new Set();'],
  ['rust', 'struct_def', 'struct Point { x: i32, }'],
  ['lua', 'pairs', 'for key, item in pairs(items) do\n print(item)\nend'],
])('%s recognizes a dedicated block with the grammar enabled', async (id, block, source) => {
  const pack = BUILTIN.find(l => l.id === id)!;
  const folder = id === 'lua' ? '@tree-sitter-grammars/' : '';
  const name = 'tree-sitter-' + id;
  await initSyntax(undefined, { [id]: readFileSync('node_modules/' + folder + name + '/' + name + '.wasm') });
  const parsed = parseCode(source, pack);
  expect(parsed.error).toBeUndefined();
  expect(parsed.prog?.[0]).toMatchObject({ block: id + '.' + block });
});

it('keeps C++ inheritance, fields and lifecycle methods structured',async()=>{
  await initSyntax(undefined,{cpp:readFileSync('node_modules/tree-sitter-cpp/tree-sitter-cpp.wasm')});
  const pack=BUILTIN.find(l=>l.id==='cpp')!;
  const result=parseCode('class Dog : public Animal { public: int age = 3; Dog() {} ~Dog() {} };',pack);
  expect(result.prog?.[0]).toMatchObject({block:'cpp.derived_class',fields:{name:'Dog',base:'Animal'},bodies:{body:[
    {block:'cpp.access'},{block:'cpp.member'},{block:'cpp.default_constructor'},{block:'cpp.destructor'},
  ]}});
});

import {SyntaxSession} from '../src/languages/syntax';
it('matches fresh trees, blocks, diagnostics and ranges across edits and grammar switches',async()=>{
  await initSyntax(undefined,Object.fromEntries(['python','javascript','cpp','c','rust','lua'].map(id=>[id,
    readFileSync('node_modules/'+(id==='lua'?'@tree-sitter-grammars/':'')+'tree-sitter-'+id+'/tree-sitter-'+id+'.wasm')])));
  const session=new SyntaxSession();
  try {
    for(const [id,base] of Object.entries({
      python:'x = "🌈"\r\nprint(x)',javascript:'let x = "🌈";\nconsole.log(x);',
      c:'int main(){return 7;}',cpp:'class A { int x = 7; };',rust:'fn main(){let x = 7;}',lua:'local x = 7\nprint(x)'
    })){
      const lang=BUILTIN.find(l=>l.id===id)!;
      const changed=base.replace('🌈','🌊').replace('7','123');
      for(const text of [base,changed,changed,'\n'+changed,changed.slice(0,-2),'',base]){
        const before=new Map(),after=new Map();
        expect(parseCode(text,lang,after,session)).toEqual(parseCode(text,lang,before));
        expect(after).toEqual(before);
      }
    }
  } finally {session.dispose();}
});
