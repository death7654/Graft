import {expect,it} from 'vitest';
import {runProgram} from '../src/engine/interpreter';
import {buildProject,resolveModules} from '../src/languages/project';
import {BUILTIN} from '../src/languages/builtin';
import type {Expr,Stmt} from '../src/types';

const num=(v:number):Expr=>({k:'num',v});
const variable=(n:string):Expr=>({k:'var',n});
const call=(name:string,...args:Expr[]):Expr=>({k:'call',name,args});
const fn=(name:string,params:string[],body:Stmt[]):Stmt=>({id:'def-'+name,kind:'function',name,params,body});
const ret=(id:string,value:Expr):Stmt=>({id,kind:'return',value});
const print=(id:string,value:Expr):Stmt=>({id,kind:'print',value});
const set=(name:string,v:number):Stmt=>({id:'set-'+name,kind:'set',name,value:num(v)});

it('selects imported overloads by argument count and rejects unresolved signatures',()=>{
  const files=[
    {name:'entry',program:[print('a',call('read')),print('b',call('read',num(8)))]},
    {name:'lib',program:[fn('read',[],[ret('zero',num(3))]),fn('read',['x'],[ret('one',variable('x'))])]},
  ];
  const graph=resolveModules(files,0);
  expect(graph.warnings).toEqual([]);
  expect(graph.shared).toHaveLength(2);
  const simulate=(value:Expr)=>runProgram([print('call',value)],400,undefined,[],false,undefined,'module',undefined,graph);
  expect(simulate(call('read')).at(-1)?.output).toEqual(['3']);
  expect(simulate(call('read',num(8))).at(-1)?.output).toEqual(['8']);
  expect(()=>simulate(call('read',num(1),num(2)))).toThrow(/No overload/);
  expect(()=>runProgram([
    fn('same',['a'],[]),fn('same',['b'],[]),print('ambiguous',call('same',num(2))),
  ])).toThrow(/Ambiguous overload/);
});

it('discovers qualified calls without pulling in an unrelated global function',()=>{
  const space:Stmt={id:'space',kind:'custom',block:'cpp.namespace',fields:{space:'tools'},inputs:{},
    bodies:{body:[fn('read',[],[ret('read',num(5))]),fn('read',['n'],[ret('n',variable('n'))])]}};
  const files=[
    {name:'entry',hasMain:true,program:[print('a',call('tools::read')),print('b',call('tools::read',num(9)))]},
    {name:'unrelated',program:[fn('read',[],[ret('wrong',num(100))])]},
    {name:'tools',program:[space]},
  ];
  const graph=resolveModules(files,0);
  expect(graph.queue.map(f=>f.name)).toEqual(['entry','tools']);
  const trace=runProgram([...graph.sharedNamespaces,...files[0].program],400,
    ()=>({label:'Namespace',sim:'namespace'}),[],false,undefined,'module',undefined,graph);
  expect(trace.at(-1)?.output).toEqual(['5','9']);
});

it('keeps module-local helpers separate across transitive imports',()=>{
  const files=[
    {name:'entry',program:[print('a',call('left')),print('b',call('right'))]},
    {name:'one',program:[fn('left',[],[ret('l',call('helper'))]),fn('helper',[],[ret('one',num(1))])]},
    {name:'two',program:[fn('right',[],[ret('r',call('helper'))]),fn('helper',[],[ret('two',call('third'))])]},
    {name:'three',program:[fn('third',[],[ret('three',num(3))])]},
  ];
  const graph=resolveModules(files,0);
  const python=BUILTIN.find(p=>p.id==='python')!;
  const trace=runProgram([...graph.shared,...files[0].program],400,undefined,[],false,undefined,'module',python.collections,graph);
  expect(trace.at(-1)?.output).toEqual(['1','3']);
  expect(buildProject(files,0,python,'import','demo',graph).warnings.join(' ')).not.toContain('Conflicting function helper');
  expect(buildProject(files,0,python,'copy','demo',graph).warnings.join(' ')).toContain('Conflicting function helper');
});

it('does not import a nested helper until a separate outer call needs it',()=>{
  const wrapper=fn('wrapper',[],[fn('local',[],[ret('inner',num(4))]),ret('inside',call('local'))]);
  const dependency={name:'other',program:[fn('local',[],[ret('external',num(8))])]};
  const entry={name:'entry',program:[wrapper,print('a',call('wrapper'))]};
  expect(resolveModules([entry,dependency],0).queue).toEqual([entry]);
  entry.program.push(print('b',call('local')));
  const graph=resolveModules([entry,dependency],0);
  expect(graph.queue).toEqual([entry,dependency]);
  const trace=runProgram([...graph.shared,...entry.program],400,undefined,[],false,undefined,'module',undefined,graph);
  expect(trace.at(-1)?.output).toEqual(['4','8']);
});

it('looks up namespace siblings and keeps qualified reads live across reopened declarations',()=>{
  const space=(id:string,body:Stmt[]):Stmt=>({id,kind:'custom',block:'cpp.namespace',
    fields:{space:'data'},inputs:{},bodies:{body}});
  const trace=runProgram([
    set('x',99),
    fn('read',[],[ret('outside',num(88))]),
    space('first',[set('x',2),fn('read',[],[ret('inside',variable('x'))])]),
    space('second',[fn('next',[],[
      {kind:'change',id:'increase',name:'x',value:num(1)},
      ret('qualified',call('read')),
    ])]),
    print('result',call('data::next')),
    print('member',{k:'custom',block:'cpp.namespace_read',fields:{space:'data',field:'x'},inputs:{}}),
    print('outside-x',variable('x')),
    print('outside-read',call('read')),
  ],400,key=>({label:key,sim:key==='cpp.namespace'?'namespace':'member_read'}));
  expect(trace.at(-1)?.output).toEqual(['3','3','99','88']);
});

it('hides caller parameters and labels globals by their defining scope',()=>{
  const steps=runProgram([
    set('x',7),
    fn('read',[],[ret('read-x',variable('x'))]),
    fn('caller',['x','secret'],[ret('caller-result',call('read'))]),
    print('result',call('caller',num(42),num(99))),
  ]);
  expect(steps.at(-1)?.output).toEqual(['7']);
  expect(steps.find(s=>s.blockId==='read-x')?.memory.variables).toEqual([
    expect.objectContaining({name:'x',scope:'global',value:'7'}),
  ]);
});

it('resolves a nested helper through its definition even from a shadowing sibling',()=>{
  const steps=runProgram([
    fn('helper',[],[ret('global-result',num(9))]),
    fn('outer',['x'],[
      fn('helper',[],[ret('read-parent',variable('x'))]),
      fn('sibling',['x'],[ret('sibling-result',call('helper'))]),
      ret('outer-result',call('sibling',num(88))),
    ]),
    print('first',call('outer',num(1))),
    print('second',call('outer',num(2))),
    print('third',call('helper')),
  ]);
  expect(steps.at(-1)?.output).toEqual(['1','2','9']);
  expect(steps.find(s=>s.blockId==='read-parent')?.memory.variables[0].scope).toBe('outer');
});

it('restores each recursive parameter while unwinding',()=>{
  const n=variable('n');
  const body:Stmt[]=[
    {kind:'if',id:'again',cond:n,body:[
      {kind:'invoke',id:'recurse',name:'count',args:[{k:'bin',op:'-',a:n,b:num(1)}]},
    ]},
    print('show',n),
  ];
  const trace=runProgram([fn('count',['n'],body),{kind:'invoke',id:'start',name:'count',args:[num(3)]}]);
  expect(trace.at(-1)?.output).toEqual(['0','1','2','3']);
  expect(trace.at(-1)?.memory.variables).toEqual([]);
});

it('writes R outer assignments to the nearest enclosing binding without marking a hidden value',()=>{
  const write:Stmt={id:'write',kind:'custom',block:'r.outer',fields:{name:'x'},inputs:{value:num(5)},bodies:{}};
  const steps=runProgram([
    set('x',1),
    fn('outer',['x'],[
      fn('inner',['x'],[write,print('local',variable('x'))]),
      {kind:'invoke',id:'invoke',name:'inner',args:[num(3)]},
      ret('parent',variable('x')),
    ]),
    print('result',call('outer',num(2))),
    print('global',variable('x')),
  ],400,()=>({label:'Outer assignment',sim:'outer_assign'}));
  expect(steps.at(-1)?.output).toEqual(['3','5','1']);
  expect(steps.find(s=>s.blockId==='write')?.memory.variables[0]).toMatchObject({scope:'inner',changed:false});
});
