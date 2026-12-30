import {expect,it} from 'vitest';
import {ProjectHistory,type ProjectState} from '../src/services/projectHistory';

function project():ProjectState{
  return {
    files:[{name:'main',program:[],hasMain:true}],active:0,name:'demo',mode:'import',language:'rust',
    editors:[{file:0,language:'rust',text:'fn work(',caret:8}],histories:[],
    other:[{path:'notes.txt',text:'note',reason:'text'},{path:'lib.py',text:'print(1)',reason:'text'}],
    regions:[{index:1,path:'lib.py',region:{start:0,end:8,line:1,last:1,title:'',kind:'Text'},
      original:'print(1)',text:'print(2)',caret:8}]
  };
}
function restart(journal:ProjectHistory,state:ProjectState){
  const restored=new ProjectHistory();
  restored.restore(state,JSON.parse(JSON.stringify(journal.snapshot(state))));
  return restored;
}

it('undoes a mixed import in one action and redoes the latest edits after a restart',()=>{
  const history=new ProjectHistory(),initial=project();
  const added=history.perform(initial,{kind:'import',
    blocks:{at:1,drop:0,add:[{name:'util',program:[]},{name:'math',program:[]}]},
    attachments:{at:2,drop:0,add:[{path:'README',text:'before',reason:'text'}]}
  })!;
  expect(added.active).toBe(1);
  added.files[2]={...added.files[2],program:[{id:'last',kind:'print',value:{k:'num',v:42}}]};
  added.other![2]={...added.other![2],text:'after'};
  added.editors.push({file:2,language:'rust',text:'fn new(',caret:7});
  added.histories.push({file:2,language:'rust',data:'stored'});
  const restored=restart(history,added);
  const removed=restored.replay(added)!;
  expect(removed).toEqual(initial);
  expect(restored.peek()).toBeUndefined();
  expect(restart(restored,removed).replay(removed,true)).toEqual(added);
});

it('reverses conversion, language selection, entry flags and region offsets together',()=>{
  const history=new ProjectHistory(),initial=project();
  const converted=history.perform(initial,{kind:'convert',language:'python',mains:[false],
    blocks:{at:1,drop:0,add:[{name:'notes',program:[]}]},
    attachments:{at:0,drop:1,add:[]}
  })!;
  expect(converted.files[0].hasMain).toBe(false);
  expect(converted.language).toBe('python');
  expect(converted.regions![0]).toMatchObject({index:0,path:'lib.py'});
  const resumed=restart(history,converted);
  const restored=resumed.replay(converted)!;
  expect(restored).toEqual(initial);
  expect(resumed.replay(restored,true)).toEqual(converted);
});

it('restores an attachment with its draft while keeping other edits',()=>{
  const initial=project(),journal=new ProjectHistory();
  const state=journal.perform(initial,{kind:'attachment',attachments:{at:1,drop:1,add:[]}})!;
  expect(state.regions).toEqual([]);
  state.other![0]={...state.other![0],text:'changed'};
  const recovered=journal.replay(state)!;
  expect(recovered.regions).toEqual(initial.regions);
  expect(recovered.other![0].text).toBe('changed');
});

it('restores language flags without replacing code edited since switching',()=>{
  const journal=new ProjectHistory();
  const state=journal.perform(project(),{kind:'language',language:'javascript',mains:[false]})!;
  state.files[0]={...state.files[0],program:[{id:'one',kind:'print',value:{k:'num',v:1}}]};
  const restored=restart(journal,state).replay(state)!;
  expect(restored.language).toBe('rust');
  expect(restored.files[0]).toMatchObject({hasMain:true,program:state.files[0].program});
  expect(restored.editors).toEqual(state.editors);
});

it('rejects the entire operation for a bad attachment or conflicting module',()=>{
  const journal=new ProjectHistory(),state=project();
  expect(()=>journal.perform(state,{kind:'import',
    blocks:{at:1,drop:0,add:[{name:'new',program:[]}]},
    attachments:{at:2,drop:0,add:[{path:'../unsafe',text:'',reason:'text'}]}
  })).toThrow();
  expect(()=>journal.perform(state,{kind:'import',
    blocks:{at:1,drop:0,add:[{name:'MAIN',program:[]}]}
  })).toThrow();
  expect(state).toEqual(project());
  expect(journal.peek()).toBeUndefined();
});

it('refuses a recovered attachment action when the saved layout has changed',()=>{
  const journal=new ProjectHistory();
  const state=journal.perform(project(),{kind:'attachment',attachments:{at:1,drop:1,add:[]}})!;
  const resumed=new ProjectHistory();
  resumed.restore({...state,other:[]},journal.snapshot(state));
  expect(resumed.peek()).toBeUndefined();
});

function sourceEdit(state:ProjectState,at:number,value:string,typing=true){
  const file=state.other![at];
  return {kind:'source' as const,at,path:file.path,expected:file.text,value,typing};
}

it('groups typing across journal snapshots and replays the final text after restart',()=>{
  const initial=project(),history=new ProjectHistory();
  const one=history.perform(initial,sourceEdit(initial,0,'notes'),100)!;
  history.snapshot(one);
  const two=history.perform(one,sourceEdit(one,0,'notes!'),200)!;
  const restored=restart(history,two);
  const undone=restored.replay(two)!;
  expect(undone.other).toEqual(initial.other);
  expect(undone.regions).toBe(initial.regions);
  expect(restored.peek()).toBeUndefined();
  expect(restart(restored,undone).replay(undone,true)!.other).toEqual(two.other);
});

it('keeps explicit saves separate from typing and rejects stale replay without consuming it',()=>{
  const initial=project(),history=new ProjectHistory();
  const typed=history.perform(initial,sourceEdit(initial,0,'draft'),100)!;
  const applied=history.perform(typed,sourceEdit(typed,0,'saved',false),200)!;
  const changed={...applied,other:applied.other!.map(f=>({...f,text:'external'}))};
  expect(()=>history.replay(changed)).toThrow(/attachment has changed/);
  expect(history.replay(applied)!.other).toEqual(typed.other);
});

it('protects a pending region edit on the same attachment during replay',()=>{
  const initial=project(),history=new ProjectHistory();
  const saved=history.perform(initial,sourceEdit(initial,1,'print(2)',false))!;
  expect(()=>history.replay(saved)).toThrow(/pending region/);
  expect(history.replay({...saved,regions:[]})!.other).toEqual(initial.other);
});

it('removes a typing group that returns to the starting text',()=>{
  const initial=project(),history=new ProjectHistory();
  const typed=history.perform(initial,sourceEdit(initial,0,'notes'),100)!;
  history.perform(typed,sourceEdit(typed,0,'note'),200);
  expect(history.peek()).toBeUndefined();
});
