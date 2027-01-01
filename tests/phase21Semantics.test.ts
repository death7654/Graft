import {beforeAll,expect,it} from 'vitest';
import {readFile} from 'node:fs/promises';
import {BUILTIN} from '../src/languages/builtin';
import {setCustomIndex,simLookup} from '../src/languages/customInfo';
import {parseCode} from '../src/languages/dynamic';
import {loadSyntax} from '../src/languages/syntaxAssets';
import {runProgram} from '../src/engine/interpreter';
import {generate} from '../src/languages/generator';
import {reviewSource} from '../src/languages/patch';
import {resolveModules} from '../src/languages/project';
import {completionIndex,suggest} from '../src/languages/complete';
import {applyNamedImports,definitionsFor,projectSymbols,visibleSymbols} from '../src/languages/projectSymbols';
import type {Stmt} from '../src/types';

beforeAll(async()=>{
  setCustomIndex(BUILTIN);
  await loadSyntax(url=>readFile(url.replace(/^\//,'')),new Set(['cpp','rust','r']));
},30000);
const pack=(id:string)=>BUILTIN.find(p=>p.id===id)!;
const print=(n:number):Stmt=>({id:'print'+n,kind:'print',value:{k:'num',v:n}});
function parse(text:string,id:string){
  const result=parseCode(text,pack(id));
  if(!result.prog||result.error)throw Error(result.error?.msg??'Missing program');
  return result.prog;
}
function output(program:Stmt[],language:string){
  const trace=runProgram(program,100,simLookup,[],false,undefined,undefined,pack(language).collections,undefined,language);
  expect(trace.some(s=>/Skipped |not simulated/.test(s.label))).toBe(false);
  return trace[trace.length-1].output;
}

it('lowers a unary C++ template and runs a call outside its definition',()=>{
  const source='template <typename T>\nT twice(T x) {\n  return x + x;\n}\n';
  const [fn]=parse(source,'cpp');
  expect(fn).toMatchObject({block:'cpp.generic_function',fields:{type:'T',argument:'x',name:'twice'}});
  const call:Stmt={kind:'print',id:'result',value:{k:'call',name:'twice',args:[{k:'num',v:21}]}};
  expect(output([fn,call],'cpp')).toEqual(['42']);
  const generated=generate([fn],pack('cpp'),{hasMain:false}).lines.map(r=>r.text).join('\n');
  expect(parse(generated,'cpp')).toContainEqual(expect.objectContaining({block:'cpp.generic_function'}));
});

it('destroys each C++ instance in reverse order before leaving a loop',()=>{
  const declaration=(name:string,n:number):Stmt=>({kind:'custom',id:name,block:'cpp.class_def',
    fields:{name},inputs:{},bodies:{body:[{kind:'custom',id:'d'+name,block:'cpp.destructor',
      fields:{name},inputs:{},bodies:{body:[print(n)]}}]}});
  const object=(type:string):Stmt=>({kind:'custom',id:'o'+type,block:'cpp.object',
    fields:{type,name:type.toLowerCase()},inputs:{},bodies:{}});
  expect(output([declaration('A',1),declaration('B',2),{kind:'repeat',id:'repeat',times:{k:'num',v:2},
    body:[object('A'),object('B')]},print(3)],'cpp')).toEqual(['2','1','2','1','3']);
});

it('clones a Rust vector independently and leaves an empty vector after take',()=>{
  const transfers=parse('fn main() {\nlet mut copy = v.clone();\nlet mut taken = std::mem::take(&mut v);\n}','rust');
  expect(transfers.map(s=>s.kind==='custom'?s.block:s.kind)).toEqual(['rust.vector_clone','rust.vector_take']);
  const vector:Stmt={id:'v',kind:'custom',block:'rust.arr_new',fields:{name:'v',items:'1'},inputs:{},bodies:{}};
  const length=(n:string):Stmt=>({kind:'print',id:n+'len',value:{k:'var',n}});
  expect(output([vector,...transfers,{id:'push',kind:'push',name:'copy',value:{k:'num',v:2}},
    length('copy'),length('taken'),length('v')],'rust')).toEqual(['[1, 2]','[1]','[]']);
});

it('keeps R assignment direction, original comments, BOM metadata and CRLF on insertion',()=>{
  const text='1 -> x\r\n# keep\r\nprint(x)\r\n';
  const [first,last]=parse(text,'r');
  const edited=[first,...parse('2 -> y','r'),last];
  const r=pack('r');
  const plan=reviewSource({path:'demo.R',text,encoding:'utf8-bom'},edited,r,r,generate(edited,r).lines);
  expect(plan.generated).toBeUndefined();
  expect(plan.encoding).toBe('utf8-bom');
  expect(plan.text).toBe('1 -> x\r\n2 -> y\r\n# keep\r\nprint(x)\r\n');
  expect(output(parse(plan.text,'r'),'r')).toEqual(['1']);
});

it('keeps ambiguous imports selectable and gives local definitions precedence',()=>{
  const files=['first','second','app'].map(name=>({name,program:[{id:name,kind:'function' as const,name:'scale',params:[],body:[]}]}));
  const table=projectSymbols(files);
  expect(definitionsFor(visibleSymbols(table,3,[[0,['scale']]]),'scale')).toHaveLength(3);
  expect(definitionsFor(visibleSymbols(table,2,[]),'scale')?.map(d=>d.block)).toEqual(['app']);
});

it('suggests extracted library API functions through a Python import alias',()=>{
  const graph=resolveModules([{name:'app',program:[]}],0);
  const index=completionIndex(graph,[],'python',undefined,[{id:'api_tools_scale',category:'api_tools',
    nativeOnly:true,message:'scale {x}',shape:'value',args:[{name:'x',kind:'input'}],code:{open:'tools.scale({x})'}}]);
  const text='import tools as t\nt.sc';
  expect(suggest(text,text.length,pack('python'),false,index).items[0].insert).toBe('scale()');
});

it('uses explicit named imports to resolve aliases for navigation and completion',()=>{
  const files=['left','right','app'].map((name,i)=>({name,program:i===2?[]:[
    {id:name,kind:'function' as const,name:'sum',params:['x'],body:[]}
  ]}));
  const symbols=visibleSymbols(projectSymbols(files),2,[]);
  applyNamedImports(symbols,files.map(f=>'src/'+f.name+'.ts'),2,
    "import {sum as total} from './right';",'typescript');
  expect(definitionsFor(symbols,'total')?.map(d=>d.block)).toEqual(['right']);
  const index=completionIndex(resolveModules(files,2),[],'typescript',symbols);
  expect(suggest('tot',3,pack('typescript'),false,index).items[0].insert).toBe('total()');
  const python='def calculate(amount):\n    return am';
  expect(suggest(python,python.length,pack('python')).items[0]).toMatchObject({label:'amount',detail:'parameter'});
});
