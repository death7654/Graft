import {expect,it} from 'vitest';
import {starters} from '../src/components/project/WorkspaceTimeline';
import {textMatches} from '../src/analysis/textMatches';
import {validateFiles} from '../src/services/validateProject';
import {ProjectHistory,type ProjectState} from '../src/services/projectHistory';
import {compareBlocks} from '../src/analysis/changes';

it('creates independent projects with an entry point only where required',()=>{
  const [cpp,data]=starters('cpp');
  const [python]=starters('python');
  expect(cpp.files.map(f=>f.hasMain)).toEqual([true,false]);
  expect(python.files[0].hasMain).toBe(false);
  expect(data.other[0].path).toBe('scores.csv');
  validateFiles(cpp.files);
  const changes=compareBlocks([],cpp.files[0].program);
  expect(changes.some(c=>c.side==='added')).toBe(true);
  expect(compareBlocks(cpp.files[0].program,cpp.files[0].program)).toEqual([]);
});
it('round trips a template tab removal through a stored project journal',()=>{
  const draft=starters('python')[0];
  const state:ProjectState={...draft,editors:[],histories:[]};
  const journal=new ProjectHistory();
  const changed=journal.perform(state,{kind:'remove',index:1})!;
  const reopened=new ProjectHistory();
  reopened.restore(changed,journal.snapshot(changed));
  const restored=reopened.replay(changed,false)!;
  expect(restored.files).toEqual(state.files);
  expect(reopened.replay(restored,true)?.files).toEqual(changed.files);
});
it('pages source matches and honors cancellation across attachments',async()=>{
  const docs=[{path:'a.py',text:'print(1)\r\n'.repeat(40),file:0,attachment:false},
    {path:'b.txt',text:'line\nPRINT(2)',file:1,attachment:true}];
  const controller=new AbortController();
  expect(await textMatches(docs,'print',40,controller.signal)).toEqual([
    {path:'b.txt',file:1,line:2,excerpt:'PRINT(2)',attachment:true}
  ]);
  controller.abort();
  expect(await textMatches(docs,'print',0,controller.signal)).toEqual([]);
});
