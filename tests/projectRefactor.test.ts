import {expect,it} from 'vitest';
import {ProjectHistory,type ProjectState,type FunctionRename} from '../src/services/projectHistory';
import {resolveCalls} from '../src/analysis/calls';

function fixture():ProjectState{
  return {
    name:'math',language:'python',mode:'import',active:1,
    files:[
      {name:'util',program:[{id:'definition',kind:'function',name:'scale',params:['n'],body:[
        {id:'recursion',kind:'return',value:{k:'call',name:'scale',args:[{k:'var',n:'n'}]}}
      ]}]},
      {name:'main',original:{path:'main.py',text:'scale(1)'},program:[
        {id:'invoke',kind:'invoke',name:'scale',args:[{k:'num',v:1}]},
        {id:'print',kind:'print',value:{k:'bin',op:'+',a:{k:'num',v:1},
          b:{k:'call',name:'scale',args:[{k:'num',v:3}]}}}
      ]},
      {name:'unrelated',program:[]}
    ],
    editors:[{file:1,language:'python',text:'scale(',caret:6}],
    histories:[0,1,2].map(file=>({file,language:'python',data:'layout-'+file}))
  };
}
const edit:FunctionRename={kind:'refactor',target:{file:0,block:'definition',name:'scale'},to:'resize'};

it('renames a recursive definition, invocation and nested call as one project action',()=>{
  const state=fixture(),before=structuredClone(state);
  const journal=new ProjectHistory();
  const next=journal.perform(state,edit)!;
  expect(state).toEqual(before);
  expect(next.files[2]).toBe(state.files[2]);
  expect(next.files[1].original).toBe(state.files[1].original);
  expect(next.editors).toBe(state.editors);
  expect(next.histories).toEqual([state.histories[2]]);
  const graph=resolveCalls(next.files);
  expect(graph.definitions[0].name).toBe('resize');
  expect(graph.calls).toHaveLength(3);
  for(const call of graph.calls){
    expect(call.status).toBe('resolved');
    expect(call.target?.block).toBe('definition');
    expect(call.name).toBe('resize');
  }
  const restarted=new ProjectHistory();
  restarted.restore(next,JSON.parse(JSON.stringify(journal.snapshot(next))));
  expect(restarted.peek()?.label).toBe('rename function');
  const original=restarted.replay(next)!;
  expect(original.files).toEqual(state.files);
  expect(original.histories).toEqual(expect.arrayContaining(state.histories));
  expect(restarted.peek()).toBeUndefined();
  expect(restarted.replay(original,true)!.files).toEqual(next.files);
});

it('resolves by definition identity when later edits change traversal order',()=>{
  const journal=new ProjectHistory();
  const changed=journal.perform(fixture(),edit)!;
  changed.files[0].program.unshift({id:'other',kind:'function',name:'helper',params:[],body:[]});
  changed.files[1].program.push({id:'added',kind:'invoke',name:'resize',args:[{k:'num',v:99}]});
  const restored=journal.replay(changed)!;
  expect(restored.files[0].program[0]).toMatchObject({name:'helper'});
  expect(restored.files[1].program[2]).toMatchObject({name:'scale',args:[{v:99}]});
  expect(resolveCalls(restored.files).calls.every(call=>call.target?.block==='definition')).toBe(true);
});

it('does not consume undo on a replaced definition or a new conflicting call',()=>{
  const journal=new ProjectHistory();
  const changed=journal.perform(fixture(),edit)!;
  changed.files[0].program[0].id='different';
  expect(()=>journal.replay(changed)).toThrow(/changed/);
  expect(journal.peek(true)).toBeUndefined();
  changed.files[0].program[0].id='definition';
  changed.files[2].program.push({kind:'invoke',id:'collision',name:'scale',args:[]});
  expect(()=>journal.replay(changed)).toThrow(/Ambiguous/);
  expect(journal.peek()?.label).toBe('rename function');
  expect(changed.files[0].program[0]).toMatchObject({name:'resize'});
});

it('keeps files and both stacks intact when preparing a changed file fails',()=>{
  const journal=new ProjectHistory(),initial=fixture();
  const reject=(candidate:ProjectState)=>{
    expect(candidate.files[1]).not.toBe(initial.files[1]);
    throw Error('Cannot stage caller');
  };
  expect(()=>journal.perform(initial,edit,1,reject)).toThrow('Cannot stage caller');
  expect(initial).toEqual(fixture());
  expect(journal.peek()).toBeUndefined();
  const next=journal.perform(initial,edit)!;
  expect(()=>journal.replay(next,false,reject)).toThrow('Cannot stage caller');
  expect(journal.peek(true)).toBeUndefined();
  expect(journal.replay(next)!.files).toEqual(initial.files);
});

it('retains the reversible name change when old Blockly snapshots exceed the journal budget',()=>{
  const initial=fixture();
  initial.histories[0].data='x'.repeat(4_000_001);
  const history=new ProjectHistory();
  const next=history.perform(initial,edit)!;
  const resumed=new ProjectHistory();
  resumed.restore(next,history.snapshot(next));
  expect(resumed.replay(next)!.files).toEqual(initial.files);
});
