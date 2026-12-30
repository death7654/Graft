import {importProject} from '../src/languages/importProject';
import {buildProject} from '../src/languages/project';
import {folderPackages} from '../src/services/tauriBridge';
import {importLine,dependencies} from '../src/languages/libraries';
import {setCustomIndex,simLookup} from '../src/languages/customInfo';
import {runProgram} from '../src/engine/interpreter';
// @vitest-environment jsdom
import * as Blockly from 'blockly';
import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {parseCode} from '../src/languages/parser';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {generate} from '../src/languages/generator';
import {resolveModules} from '../src/languages/project';
import {libraryItems,pageSize} from '../src/components/blockly/library';
import {layout,toProgram,toolbox,TypeChecker} from '../src/components/blockly/BlocklyPane';
import {registerPacks} from '../src/components/blockly/customBlocks';
import {parseVector} from '../src/languages/modules/rust/typeBlocks';
import {validatePack} from '../src/languages/pack';
import {canonical} from '../src/types/equivalence';
import {argumentText,parseFieldArgs} from '../src/languages/arguments';

it('round-trips C++ namespace functions as independent roots through workspace serialization',()=>{
  const lang=BUILTIN.find(l=>l.id==='cpp')!;
  const source=[
    'namespace tools {',
    '  int value() { return 5; }',
    '  int value(int n) { return n; }',
    '}',
    'int main() {',
    '  tools::value(tools::value());',
    '  std::cout << tools::value(9) << std::endl;',
    '}',
  ].join('\n');
  const parsed=parseCode(source,lang);
  expect(parsed.error).toBeUndefined();
  expect(parsed.prog?.[0]).toMatchObject({kind:'custom',block:'cpp.namespace',sourceScope:'file',
    bodies:{body:[{kind:'function',params:[]},{kind:'function',params:['n']}]}});
  expect(parsed.prog?.[1]).toMatchObject({kind:'invoke',name:'tools::value',args:[{k:'call',name:'tools::value'}]});
  const workspace=new Blockly.Workspace(),restored=new Blockly.Workspace();
  try{
    Blockly.serialization.workspaces.load(layout(parsed.prog!,true),workspace);
    Blockly.serialization.workspaces.load(Blockly.serialization.workspaces.save(workspace),restored);
    const roots=restored.getTopBlocks(false);
    const functions=roots.filter(b=>b.type==='cpp_namespace_function');
    expect(functions).toHaveLength(2);
    for(const fn of functions){
      expect(fn.getFieldValue('SPACE')).toBe('tools');
      expect(fn.getParent()).toBeNull();
      expect(fn.previousConnection).toBeNull();
      expect(fn.nextConnection).toBeNull();
    }
    expect(roots.find(b=>b.type==='program_entry')?.getNextBlock()?.type).toBe('function_call');
    const decoded=toProgram(restored);
    expect(canonical(decoded)).toBe(canonical(parsed.prog));
    const output=generate(decoded,lang,{hasMain:true}).lines.map(row=>row.text).join('\n');
    expect(output).toContain('tools::value(tools::value());');
    expect(canonical(parseCode(output,lang).prog)).toBe(canonical(decoded));
    functions[0].setFieldValue('alternate','SPACE');
    expect(toProgram(restored).filter(s=>s.kind==='custom'&&s.block==='cpp.namespace')).toHaveLength(2);
  }finally{workspace.dispose();restored.dispose();}
});

it('keeps qualified expressions structured in neutral argument fields',()=>{
  const text='tools::value(tools::base), tools::value(9)';
  const args=parseFieldArgs(text);
  expect(args).toMatchObject([
    {k:'call',name:'tools::value',args:[{k:'custom',block:'cpp.namespace_read',fields:{space:'tools',field:'base'}}]},
    {k:'call',name:'tools::value',args:[{k:'num',v:9}]},
  ]);
  expect(args.map(argumentText).join(', ')).toBe(text);
});

const rust=BUILTIN.find(l=>l.id==='rust')!;
const python=BUILTIN.find(l=>l.id==='python')!;
beforeAll(async()=>{
  registerPacks(BUILTIN);
  await loadSyntax(async url=>new Uint8Array(await readFile(url.replace(/^\//,''))));
},30000);

it('checks known socket types while allowing unresolved variable expressions',()=>{
  const ws=new Blockly.Workspace();
  try{
    const checker=new TypeChecker();
    const input=ws.newBlock('cb_cpp__arr_set').getInput('index')!.connection!;
    for(const [type,allowed] of [
      ['num',true],['var_get',true],['str',false],['cb_python__py_input_text',false],
      ['cb_python__py_int',true],['graft_rust_vec',false],
    ] as const){
      expect(checker.doTypeChecks(input,ws.newBlock(type).outputConnection!),type).toBe(allowed);
    }
  }finally{ws.dispose();}
});

it('rejects invalid socket declarations before registration',()=>{
  const pack=BUILTIN.find(p=>p.id==='cpp')!;
  for(const patch of [{inputType:'RustVec'},{inputType:'int',default:0.5},{inputType:'str',default:0}]){
    const customBlocks=pack.customBlocks!.map(b=>b.id!=='arr_set'?b:{
      ...b,args:b.args!.map(a=>a.name==='index'?{...a,...patch}:a)
    });
    expect(validatePack({...pack,customBlocks}).errors.join(' ')).toMatch(/inputType|default/);
  }
});

it('preserves Rust type token boundaries and rejects unbalanced array dimensions',()=>{
  expect(parseVector(' Vec < [ Vec < crate :: Row > ; 0 ] > ')).toBeDefined();
  for(const malformed of ['V ec<i32>','Vec<i 32>','Vec<[i32;1 2]>','Vec<Vec<i32>','Vec<[i32;4294967296]>','Vec<i32>>'])
    expect(parseVector(malformed),malformed).toBeUndefined();
});

it('checks both reads and writes before indexing the simulated heap',()=>{
  setCustomIndex(BUILTIN);
  const create={kind:'custom' as const,id:'a',block:'python.repeat_array',
    fields:{name:'nums',count:'2',value:'7'},inputs:{},bodies:{}};
  for(const index of [{k:'num',v:0.5},{k:'str',v:'0'},{k:'num',v:2},{k:'num',v:-1}] as const){
    expect(()=>runProgram([create,{kind:'print',id:'read',value:{
      k:'idx',a:{k:'var',n:'nums'},b:index
    }}],10,simLookup)).toThrow(/Index/);
    expect(()=>runProgram([create,{kind:'custom',id:'write',block:'python.arr_set',
      fields:{name:'nums'},inputs:{index,value:{k:'num',v:5}},bodies:{}
    }],10,simLookup)).toThrow(/Index/);
  }
});

it('reopens nested vectors as composable Rust types and regenerates the edited declaration',()=>{
  expect(toolbox(rust).contents.map(c=>c.name)).toContain('Types');
  expect(toolbox(python).contents.map(c=>c.name)).not.toContain('Types');
  const {prog}=parseCode('fn main() {\n    let mut rows: Vec<Vec<i32>> = Vec::new();\n}',rust);
  expect(prog?.[0]).toMatchObject({block:'rust.typed_vec',fields:{vectorType:'Vec<Vec<i32>>'}});
  const ws=new Blockly.Workspace();
  try{
    Blockly.serialization.workspaces.load(layout(prog!),ws);
    const top=ws.getTopBlocks(false)[0];
    const outer=top.getInputTargetBlock('vectorType')!;
    const inner=outer.getInputTargetBlock('ELEMENT')!;
    expect(inner.type).toBe(outer.type);
    const leaf=inner.getInputTargetBlock('ELEMENT')!;
    leaf.setFieldValue('f64','TYPE');
    const checker=new TypeChecker();
    expect(checker.doTypeChecks(outer.getInput('ELEMENT')!.connection!,ws.newBlock('num').outputConnection!)).toBe(false);
    expect(checker.doTypeChecks(top.getInput('vectorType')!.connection!,leaf.outputConnection!)).toBe(false);
    const text=generate(toProgram(ws),rust).lines.map(l=>l.text).join('\n');
    expect(text).toContain('let mut rows: Vec<Vec<f64>> = Vec::new();');
    inner.unplug();
    expect(toProgram(ws)[0]).toMatchObject({fields:{vectorType:'Vec<i32>'}});
  }finally{ws.dispose();}
});
it('extracts project definitions on demand without copying function bodies',()=>{
  const lib={name:'helpers',program:parseCode('def scale(x, factor):\n    return x * factor',python).prog!};
  const main={name:'main',program:parseCode('print(1)',python).prog!};
  const graph=resolveModules([main,lib],0);
  expect(graph.shared).toHaveLength(0);
  expect(toolbox(python).contents.map(c=>c.name)).toContain('Libraries');
  const items=libraryItems(graph);
  expect(items[0]).toMatchObject({text:'helpers'});
  expect(items[1]).toMatchObject({type:'function_call',fields:{NAME:'scale',ARGS:'x, factor'}});
  expect(items[2]).toMatchObject({type:'function_call_value'});
  const ws=new Blockly.Workspace();
  try{
    Blockly.serialization.blocks.append(items[1] as Blockly.serialization.blocks.State,ws);
    const program=toProgram(ws);
    expect(program.map(s=>s.kind)).toEqual(['invoke']);
    expect(resolveModules([{...main,program},lib],0).shared).toHaveLength(1);
  }finally{ws.dispose();}
  expect(libraryItems(resolveModules([main,lib,{...lib,name:'another'}],0)).some(i=>i.kind==='block')).toBe(false);
});
it('limits the flyout to a page of signatures',()=>{
  const entry={name:'main',program:[]};
  const files=Array.from({length:pageSize+1},(_,n)=>({name:'lib'+n,program:[{kind:'function' as const,id:String(n),name:'fn'+n,params:[],body:[]}]}));
  const graph=resolveModules([entry,...files],0);
  expect(libraryItems(graph).filter(i=>i.kind==='block')).toHaveLength(2*pageSize);
  expect(libraryItems(graph,1).filter(i=>i.kind==='block')).toHaveLength(2);
});

it('nests fixed-size arrays and vectors in the Rust type editor',()=>{
  const ws=new Blockly.Workspace();
  try{
    const {prog}=parseCode('fn main() {\n    let mut rows: Vec<[[i32; 3]; 2]> = Vec::new();\n}',rust);
    Blockly.serialization.workspaces.load(layout(prog!),ws);
    const array=ws.getTopBlocks(false)[0].getInputTargetBlock('vectorType')!.getInputTargetBlock('ELEMENT')!;
    expect(array.type).toBe('graft_rust_array');
    array.setFieldValue(5,'SIZE');
    expect(generate(toProgram(ws),rust).lines.map(l=>l.text).join('\n')).toContain('Vec<[[i32; 3]; 5]>');
  }finally{ws.dispose();}
});
for(const lang of BUILTIN)it(lang.id+' regenerates and simulates repeated array values',()=>{
  setCustomIndex(BUILTIN);
  const block=lang.id+'.repeat_array';
  const item={kind:'custom' as const,id:'a',block,fields:{name:'nums',count:'3',value:'7'},inputs:{},bodies:{}};
  const text=generate([item],lang).lines.map(l=>l.text).join('\n');
  const {prog}=parseCode(text,lang);
  expect(prog,text).toEqual([expect.objectContaining({block,fields:item.fields})]);
  expect(runProgram(prog!,10,simLookup)[0].memory.heap[0].items).toEqual([7,7,7]);
  expect(runProgram([{...item,fields:{...item.fields,count:'0'}}],10,simLookup)[0].memory.heap[0].items).toEqual([]);
});
it('catalogs direct imports without crawling nested npm dependencies',()=>{
  const result=folderPackages(['app/node_modules/@scope/data/package.json','app/node_modules/ui/package.json',
    'app/node_modules/ui/node_modules/hidden/package.json','app/.venv/Lib/site-packages/numpy/__init__.py',
    'app/.venv/Lib/site-packages/numpy/internal.py'].map(webkitRelativePath=>({webkitRelativePath})));
  expect(result.javascript).toEqual(['@scope/data','ui']);
  expect(result.python).toEqual(['numpy']);
  expect(importLine('my-crate@1.2.3',rust)).toBe('use my_crate;');
  expect(dependencies(['my-crate@1.2.3'],rust,new Set())).toContain('my-crate = "1.2.3"');
});

for(const [id,ext,helper,main,after] of [
  ['rust','rs','fn helper() {}','fn main() { helper(); }','pub fn identity<T>(x:T) -> T { x }'],
  ['cpp','cpp','void helper() {}','int main() { helper(); }','template<class T> T identity(T x) { return x; }'],
  ['c','c','void helper(void) {}','int main(void) { helper(); }','int identity(int x) { return x; }']
]){
  it(id+' uses the declared entry, isolates definitions, and never invents main for a library',()=>{
    const lang=BUILTIN.find(l=>l.id===id)!;
    const imported=importProject([{path:'main.'+ext,text:after},{path:'app.'+ext,text:[helper,main,after].join('\n')}],BUILTIN)!;
    expect(imported.active).toBe(1);
    const [lib,app]=imported.files;
    expect(lib.hasMain).toBe(false);
    expect(app.hasMain).toBe(true);
    for(const file of [lib,app]){
      const ws=new Blockly.Workspace();
      try{
        Blockly.serialization.workspaces.load(layout(file.program,file.hasMain),ws);
        const roots=ws.getTopBlocks(false);
        const entry=roots.find(b=>b.type==='program_entry');
        expect(!!entry).toBe(file===app);
        if(entry)expect(entry.getDescendants(false).map(b=>b.type)).toEqual(['program_entry','function_call']);
        const defs=roots.filter(b=>b.type==='function_def'||b.type.startsWith('definition_'));
        expect(defs.map(b=>b.type),JSON.stringify(file.program)).toHaveLength(file===app?2:1);
        for(const def of defs){
          expect(def.getParent()).toBeNull();
          expect(def.previousConnection).toBeNull();
          expect(def.nextConnection).toBeNull();
        }
        const program=toProgram(ws);
        for(const mode of ['copy','import'] as const){
          const output=buildProject([{...file,program}],0,lang,mode).outputs[0].lines.map(l=>l.text).join('\n');
          if(!entry)expect(output).not.toMatch(/\bmain\s*\(/);
          else{
            expect(output.match(/\bmain\s*\(/g)).toHaveLength(1);
            expect(output.indexOf('identity')).toBeLessThan(output.indexOf('main('));
            expect(output.slice(output.indexOf('main('))).toContain('helper();');
          }
        }
      }finally{ws.dispose();}
    }
  });
}
it('leaves Python module calls outside function definitions without a main hat',()=>{
  const file=importProject([{path:'tools.py',text:'def add(x):\n    return x + 1\nadd(2)'}],BUILTIN)!.files[0];
  const roots=layout(file.program,file.hasMain).blocks.blocks;
  expect(roots.map(b=>b.type)).toEqual(['function_call','function_def']);
});

import {languageWords,highlightOf} from '../src/languages/highlight';
import {withEntry,chooseEntry} from '../src/languages/startPoint';
import type {SourceFile} from '../src/languages/project';
import {cleanSavedFiles} from '../src/languages/comments';

it.each(BUILTIN)('round trips $id keyword fields and matches highlighting',lang=>{
  const words=languageWords(lang.id);
  expect(words.length).toBeGreaterThan(10);
  expect(highlightOf(lang).keywords).toEqual(expect.arrayContaining(words));
  const ws=new Blockly.Workspace();
  try{
    const block=ws.newBlock('cb_'+lang.id+'__code');
    for(const word of words){
      block.setFieldValue(word,'KEYWORD');
      block.setFieldValue('item','code');
      expect(toProgram(ws)[0]).toMatchObject({fields:{code:word+' item'}});
    }
  }finally{ws.dispose();}
});

it('keeps Rust visibility, typed functions and module declarations outside main',()=>{
  const source='pub mod utils;\npub(crate) fn twice(n: i32) -> i32 { return n + n; }\npub fn start() {}';
  const parsed=parseCode(source,rust);
  expect(parsed.prog,parsed.error?.msg).toBeDefined();
  const ws=new Blockly.Workspace();
  try{
    Blockly.serialization.workspaces.load(layout(parsed.prog!),ws);
    const roots=ws.getTopBlocks(false);
    expect(roots.filter(b=>b.type==='rust_function_def')).toHaveLength(2);
    expect(roots.find(b=>b.getField('KEYWORD'))?.getFieldValue('KEYWORD')).toBe('mod');
    const program=toProgram(ws);
    const lines=generate(program,rust,{hasMain:false}).lines.map(l=>l.text).join('\n');
    expect(lines).toContain('pub mod utils;');
    expect(lines).toContain('pub(crate) fn twice(n: i32) -> i32 {');
    expect(lines).toContain('pub fn start() {');
    expect(lines).not.toContain('fn main(');
    const files=chooseEntry([{program,name:'lib'}],0,'start');
    const runnable=generate(files[0].program,rust,{hasMain:files[0].hasMain}).lines.map(l=>l.text).join('\n');
    expect(runnable).toMatch(/fn main\(\) \{\s*start\(\);/);
    expect(program).toHaveLength(3);
  }finally{ws.dispose();}
});

it('detects real entry points in legacy sources and ignores comments and methods',()=>{
  for(const [text,expected] of [['fn main() {}',true],['// fn main() {}\nimpl T { fn main() {} }',false]] as const)
    expect(withEntry({name:'main',original:{path:'main.rs',text},program:[]},rust).hasMain).toBe(expected);
  expect(generate([],rust).lines.map(l=>l.text).join('\n')).not.toContain('fn main(');
});
if(process.env.GRAFT_COMMENT_FIXTURE)it('restores the saved Rust library without a synthetic entry',async()=>{
  const data=JSON.parse((await readFile(process.env.GRAFT_COMMENT_FIXTURE!,'utf8')).replace(/^\uFEFF/,'')) as {files:SourceFile[]};
  for(const f of cleanSavedFiles(data.files)){
    const file=withEntry(f,rust);
    expect(file.hasMain,file.name).toBe(false);
    const output=generate(file.program,rust,{hasMain:file.hasMain}).lines.map(l=>l.text).join('\n');
    expect(output,file.name).not.toMatch(/\bfn main\s*\(/);
  }
});
