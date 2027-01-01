import 'fake-indexeddb/auto';
import {ProjectHistory} from '../src/services/projectHistory';
import {expect,it,vi} from 'vitest';
import {DraftSession,listDrafts,type Draft} from '../src/services/drafts';

const draft=(name:string):Draft=>({
  name,language:'python',mode:'import',active:0,
  files:[{name:'main',program:[]},{name:'util',program:[]}],
  other:[{path:'notes',text:name,reason:'text'}],
  editors:[{file:0,language:'python',text:name,caret:1}]
});

it('opens old numeric rows and forks competing changes without mixing files or attachments',async()=>{
  const start=draft('start');
  await new DraftSession().save(start);
  const a=new DraftSession(),b=new DraftSession();
  const first=(await a.restore())!,second=(await b.restore())!;
  const left={...first,name:'left',files:[first.files[0]],other:[]};
  const right={...second,name:'right',editors:draft('right').editors};
  await Promise.all([a.save(left),b.save(right)]);
  expect(a.slot).not.toBe(b.slot);
  expect(await new DraftSession(a.slot).restore()).toEqual(left);
  expect(await new DraftSession(b.slot).restore()).toEqual(right);
  const shortened={...right,files:[right.files[0]],other:[]};
  await b.save(shortened);
  expect(await new DraftSession(b.slot).restore()).toEqual(shortened);
  expect(await new DraftSession(a.slot).restore()).toEqual(left);
  expect((await listDrafts()).map(item=>item.name)).toEqual(expect.arrayContaining(['left','right']));
});

it('rolls back an uncloneable write and retries from a complete baseline',async()=>{
  const owner=new DraftSession('window-retry');
  const valid=draft('original');
  await owner.save(valid);
  const bad={...draft('failed'),other:[{...valid.other[0],bad:()=>0}]};
  await expect(owner.save(bad)).rejects.toBeDefined();
  expect(await new DraftSession(owner.slot).restore()).toEqual(valid);
  const next=draft('next');
  await owner.save(next);
  expect(await new DraftSession('window-retry').restore()).toEqual(next);
});

it('isolates two simultaneous first saves and preserves order of queued updates',async()=>{
  const a=new DraftSession('window-new'),b=new DraftSession('window-new');
  await Promise.all([a.save(draft('a')),b.save(draft('b')),b.save(draft('latest'))]);
  expect(a.slot).not.toBe(b.slot);
  expect(await new DraftSession(a.slot).restore()).toEqual(draft('a'));
  expect(await new DraftSession(b.slot).restore()).toEqual(draft('latest'));
});

it('commits the project journal in the same window slot as its files',async()=>{
  const history=new ProjectHistory();
  const start=draft('journal');
  const state=history.perform({...start,editors:start.editors!,histories:[]},{kind:'remove',index:1})!;
  const owner=new DraftSession('window-history');
  await owner.save({...start,...state,journal:history.snapshot(state)});
  const recovered=(await new DraftSession(owner.slot).restore())!;
  const restarted=new ProjectHistory();
  restarted.restore(recovered,recovered.journal);
  const undo=restarted.replay({...recovered,editors:recovered.editors!,histories:recovered.histories!});
  expect(undo?.files).toEqual(start.files);
  expect(undo?.editors).toEqual(start.editors);
  expect(undo?.active).toBe(1);
});

it('retries a quota failure with the live draft and keeps history in memory',async()=>{
  const owner=new DraftSession('window-quota');
  const original=draft('quota');
  const history=new ProjectHistory();
  const state=history.perform({...original,editors:original.editors!,histories:[]},{kind:'name',value:'next'})!;
  const next={...original,...state,journal:history.snapshot(state)};
  const put=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementationOnce(()=>{
    throw new DOMException('Full','QuotaExceededError');
  });
  try{
    await owner.save(next);
    expect(owner.historySkipped).toBe(true);
    const loaded=await new DraftSession(owner.slot).restore();
    expect(loaded?.journal).toBeUndefined();
    expect(loaded?.files).toEqual(next.files);
    expect(loaded?.editors).toEqual(next.editors);
    expect(history.peek()?.label).toBe('rename project');
    await owner.save(next);
    expect(owner.historySkipped).toBe(false);
    expect((await new DraftSession(owner.slot).restore())?.journal).toEqual(next.journal);
  }finally{put.mockRestore();}
});

it('recovers deleted rows without changing the active revision after a failed transaction',async()=>{
  const owner=new DraftSession('window-delta');
  const a=draft('before'),b={...draft('after'),files:[a.files[0]],other:[]};
  await owner.save(a);
  await owner.save(b);
  const broken={...a,files:[{...a.files[0],bad:()=>0}]};
  await expect(owner.save(broken)).rejects.toBeDefined();
  expect(await new DraftSession(owner.slot).restore(true)).toEqual(a);
  expect(await new DraftSession(owner.slot).restore()).toEqual(b);
});
