import {expect,it} from 'vitest';
import {runProgram} from '../src/engine/interpreter';
import {BUILTIN} from '../src/languages/builtin';
import {validatePack} from '../src/languages/pack';
import type {Expr,Stmt} from '../src/types';

const variable=(n:string):Expr=>({k:'var',n});
const number=(v:number):Expr=>({k:'num',v});
const at=(a:Expr,index:number):Expr=>({k:'idx',a,b:number(index)});
const push=(id:string,name:string,value:Expr):Stmt=>({id,kind:'push',name,value});
const print=(id:string,value:Expr):Stmt=>({id,kind:'print',value});
const row=variable('row'),matrix=variable('matrix');

function simulate(id:string,program:Stmt[]){
  const pack=BUILTIN.find(p=>p.id===id)!;
  expect(pack.collections).toBeDefined();
  return runProgram(program,400,key=>{
    const def=pack.customBlocks?.find(d=>key===id+'.'+d.id);
    return def?{label:def.id,sim:def.sim}:undefined;
  },[],false,undefined,undefined,pack.collections);
}
const assign:Stmt={id:'copy',kind:'set',name:'other',value:row};
const seed=push('seed','row',number(1));
const mutate=push('mutate','other',number(2));

it.each(['python','ruby','javascript','typescript','java','csharp','lua'])(
  '%s shares a row after assignment',id=>{
    expect(simulate(id,[seed,assign,mutate,print('result',row)]).at(-1)?.output).toEqual(['[1, 2]']);
  });
it.each(['cpp','r'])('%s gives the destination independent values',id=>{
  expect(simulate(id,[seed,assign,mutate,print('source',row),print('copy',variable('other'))])
    .at(-1)?.output).toEqual(['[1]','[1, 2]']);
});
it('rejects C array assignment and invalid pack policies',()=>{
  expect(()=>simulate('c',[seed,assign])).toThrow('explicit element copy');
  expect(validatePack({...BUILTIN[0],collections:{assignment:'guess'}}).errors.join(' ')).toContain('collections');
});
it.each(['python','ruby'])('%s supports end-relative reads and writes',id=>{
  const write:Stmt={id:'write',kind:'custom',block:id+'.arr_set',fields:{name:'row'},
    inputs:{index:number(-1),value:number(8)},bodies:{}};
  expect(simulate(id,[seed,write,print('last',at(row,-1))]).at(-1)?.output).toEqual(['8']);
  expect(()=>simulate(id,[seed,print('bad',at(row,-2))])).toThrow('outside');
});
it('tracks moved Rust vectors and disallows moves through indexing',()=>{
  const steps=simulate('rust',[seed,assign,mutate,print('result',variable('other'))]);
  expect(steps.at(-1)?.output).toEqual(['[1, 2]']);
  expect(steps.at(-1)?.memory.variables.find(v=>v.name==='row')?.value).toBe('moved');
  expect(()=>simulate('rust',[seed,assign,print('bad',row)])).toThrow('moved collection');
  expect(()=>simulate('rust',[seed,push('nest','matrix',row),
    {kind:'set',id:'read',name:'other',value:at(matrix,0)}])).toThrow('indexed collection');
});
it('copies Rust repeated integer arrays and rejects resizing them',()=>{
  const fixed:Stmt={kind:'custom',id:'fixed',block:'rust.repeat_array',
    fields:{name:'row',value:'3',count:'2'},inputs:{},bodies:{}};
  const last=simulate('rust',[fixed,assign]).at(-1)!;
  expect(last.memory.heap.map(h=>h.items)).toEqual([[3,3],[3,3]]);
  expect(()=>simulate('rust',[fixed,assign,mutate])).toThrow('fixed-length');
});

it('keeps row references across aliases without changing earlier heap snapshots',()=>{
  const steps=runProgram([
    push('a','row',number(4)),push('b','matrix',row),push('c','matrix',row),
    {kind:'set',id:'d',name:'alias',value:at(matrix,0)},
    push('e','alias',number(7)),
    print('f',at(at(matrix,1),1)),print('g',{k:'len',a:at(matrix,0)}),print('h',matrix)
  ]);
  const before=steps[3].memory.heap,after=steps[4].memory.heap;
  expect(before[0].items).toEqual([4]);
  expect(after[0].items).toEqual([4,7]);
  expect(after[1]).toBe(before[1]);
  expect(after[1].items).toEqual([{ref:after[0].id},{ref:after[0].id}]);
  expect(steps.at(-1)?.output).toEqual(['7','2','[[4, 7], [4, 7]]']);
});

it('preserves a row through a function argument, return value and loop binding',()=>{
  const steps=runProgram([
    {id:'a',kind:'function',name:'first',params:['rows'],body:[
      {id:'b',kind:'return',value:at(variable('rows'),0)}
    ]},
    push('c','row',number(9)),push('d','matrix',row),
    print('e',at({k:'call',name:'first',args:[matrix]},0)),
    {id:'f',kind:'for',iterable:true,name:'item',from:number(0),to:matrix,
      body:[print('g',at(variable('item'),0))]}
  ]);
  expect(steps.at(-1)?.output).toEqual(['9','9']);
});

it('stores cycles as finite references and limits recursive display',()=>{
  const steps=runProgram([push('a','row',number(1)),push('b','row',row),print('c',row)]);
  expect(steps.at(-1)?.output).toEqual(['[1, [...]]']);
  expect(()=>JSON.stringify(steps)).not.toThrow();
});
