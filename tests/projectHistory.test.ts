import {expect,it} from 'vitest';
import {ProjectHistory,type ProjectState} from '../src/services/projectHistory';

function project():ProjectState{
  return {
    name:'demo',mode:'import',active:1,
    files:['main','utils','extra'].map(name=>({name,entry:name==='utils'||undefined,program:[]})),
    editors:[{file:1,language:'python',text:'unfinished(',caret:11},
      {file:1,language:'rust',text:'fn test(',caret:8},
      {file:2,language:'python',text:'print(3)',caret:3}],
    histories:[{file:1,language:'python',data:'one'},{file:2,language:'python',data:'two'}]
  };
}

it('restores a deleted middle tab and its independent editor and Blockly histories',()=>{
  const journal=new ProjectHistory(),original=project();
  const deleted=journal.perform(original,{kind:'remove',index:1})!;
  expect(deleted.files.map(f=>f.name)).toEqual(['main','extra']);
  expect(deleted.active).toBe(0);
  expect(deleted.histories).toEqual([{file:1,language:'python',data:'two'}]);
  expect(deleted.editors).toMatchObject([{file:1,text:'print(3)'}]);
  const restored=journal.replay(deleted)!;
  expect(restored.files).toEqual(original.files);
  expect(restored.active).toBe(1);
  expect(restored.editors).toEqual(expect.arrayContaining(original.editors));
  expect(restored.histories).toEqual(expect.arrayContaining(original.histories));
  expect(journal.replay(restored,true)).toEqual(deleted);
});

it('replays an added file with edits made after its creation',()=>{
  const journal=new ProjectHistory();
  const initial=project();
  const added=journal.perform(initial,{kind:'insert',index:3,data:{file:{name:'work',program:[]}}})!;
  added.files[3]={...added.files[3],program:[{kind:'print',id:'a',value:{k:'num',v:7}}]};
  added.editors.push({file:3,language:'python',text:'if ',caret:3});
  const removed=journal.replay(added)!;
  expect(removed).toEqual(initial);
  expect(journal.replay(removed,true)).toEqual(added);
});

it('groups consecutive typing on one field and preserves subsequent block edits',()=>{
  const journal=new ProjectHistory();
  let state=journal.perform(project(),{kind:'rename',index:1,value:'util'},100)!;
  state=journal.perform(state,{kind:'rename',index:1,value:'utility'},200)!;
  state.files[1]={...state.files[1],hasMain:true};
  state=journal.replay(state)!;
  expect(state.files[1]).toMatchObject({name:'utils',hasMain:true});
  expect(journal.peek()).toBeUndefined();
  expect(journal.replay(state,true)!.files[1].name).toBe('utility');
});

it('tracks project settings separately and discards redo after a new change',()=>{
  const journal=new ProjectHistory();
  let state=journal.perform(project(),{kind:'name',value:'math'})!;
  state=journal.perform(state,{kind:'libraries',index:0,value:'mathlib'})!;
  state=journal.perform(state,{kind:'mode',value:'copy'})!;
  state=journal.perform(state,{kind:'entry',index:-1})!;
  expect(state.files.some(f=>f.entry)).toBe(false);
  state=journal.replay(state)!;
  expect(state.files[1].entry).toBe(true);
  state=journal.replay(state)!;
  expect(state.mode).toBe('import');
  state=journal.replay(state)!;
  expect(state.files[0].libs).toBeUndefined();
  state=journal.replay(state)!;
  expect(state.name).toBe('demo');
  expect(journal.peek(true)).toBeDefined();
  journal.perform(state,{kind:'name',value:'different'});
  expect(journal.peek(true)).toBeUndefined();
  journal.clear();
  expect(journal.peek()).toBeUndefined();
});

it('keeps rejected edits out of history and bounds retained steps',()=>{
  const journal=new ProjectHistory();
  let state=project();
  expect(()=>journal.perform(state,{kind:'remove',index:3})).toThrow();
  expect(()=>journal.perform({...state,files:[state.files[0]]},{kind:'remove',index:0})).toThrow();
  expect(journal.peek()).toBeUndefined();
  for(let i=0;i<55;i++)state=journal.perform(state,{kind:'name',value:String(i)},i*1000)!;
  for(let i=0;i<50;i++)state=journal.replay(state)!;
  expect(state.name).toBe('4');
  expect(journal.peek()).toBeUndefined();
});

it('drops a superseded entry selection without losing unrelated project edits',()=>{
  const journal=new ProjectHistory();
  let state=journal.perform(project(),{kind:'name',value:'kept'})!;
  state=journal.perform(state,{kind:'entry',index:0})!;
  journal.forgetTarget();
  state=journal.replay(state)!;
  expect(state.name).toBe('demo');
  expect(state.files[0].entry).toBe(true);
  journal.branch();
  expect(journal.peek(true)).toBeUndefined();
});

it('keeps the same active file when undo removes an inactive tab',()=>{
  const journal=new ProjectHistory();
  const state=journal.perform(project(),{kind:'insert',index:3,data:{file:{name:'new',program:[]}}})!;
  const restored=journal.replay({...state,active:2})!;
  expect(restored.files[restored.active].name).toBe('extra');
});

it('recovers both directions of project history and the deleted tab contents',()=>{
  const journal=new ProjectHistory(),initial=project();
  const deleted=journal.perform(initial,{kind:'remove',index:1})!;
  const renamed=journal.perform(deleted,{kind:'name',value:'renamed'})!;
  const saved=journal.replay(renamed)!;
  const restarted=new ProjectHistory();
  restarted.restore(saved,JSON.parse(JSON.stringify(journal.snapshot(saved))));
  expect(restarted.peek()?.label).toBe('delete file');
  expect(restarted.peek(true)?.label).toBe('rename project');
  const restored=restarted.replay(saved)!;
  expect(restored.files).toEqual(initial.files);
  expect(restored.editors).toEqual(expect.arrayContaining(initial.editors));
  expect(restored.histories).toEqual(expect.arrayContaining(initial.histories));
  const again=restarted.replay(restored,true)!;
  expect(restarted.replay(again,true)).toEqual(renamed);
});

it('validates indices in replay order after a file was removed',()=>{
  const journal=new ProjectHistory();
  const renamed=journal.perform(project(),{kind:'rename',index:2,value:'last'})!;
  const saved=journal.perform(renamed,{kind:'remove',index:1})!;
  const restarted=new ProjectHistory();
  restarted.restore(saved,journal.snapshot(saved));
  const restored=restarted.replay(saved)!;
  expect(restarted.replay(restored)!.files[2].name).toBe('extra');
});

it('discards damaged, incompatible or stale journals without changing the files',()=>{
  const journal=new ProjectHistory(),initial=project();
  const state=journal.perform(initial,{kind:'remove',index:1})!;
  const valid=journal.snapshot(state)!;
  const restarted=new ProjectHistory();
  for(const invalid of [
    {...valid,version:2 as never},
    {...valid,past:['{']},
    {...valid,past:[JSON.stringify({kind:'remove',index:999})]},
    {...valid,past:[JSON.stringify({kind:'insert',index:0,data:{file:{name:'bad',program:[null]}}})]},
    {...valid,future:['null']},
    {...valid,past:Array(51).fill(valid.past[0])}
  ]){
    restarted.restore(state,valid);
    restarted.restore(state,invalid);
    expect(restarted.peek()).toBeUndefined();
    expect(restarted.peek(true)).toBeUndefined();
  }
  restarted.restore({...state,files:[...state.files].reverse()},valid);
  expect(restarted.peek()).toBeUndefined();
  expect(state.files.map(file=>file.name)).toEqual(['main','extra']);
});

it('trims at an oversized action without retaining older, unsafe indices',()=>{
  const journal=new ProjectHistory();
  const initial=project();
  initial.editors[0]={...initial.editors[0],text:'x'.repeat(4_000_001)};
  const renamed=journal.perform(initial,{kind:'rename',index:2,value:'last'})!;
  const removed=journal.perform(renamed,{kind:'remove',index:1})!;
  const state=journal.perform(removed,{kind:'mode',value:'copy'})!;
  const restarted=new ProjectHistory();
  restarted.restore(state,journal.snapshot(state));
  expect(restarted.replay(state)!.mode).toBe('import');
  expect(restarted.peek()).toBeUndefined();
  const previous=journal.replay(state)!;
  expect(journal.replay(previous)!.files).toEqual(renamed.files);
});
