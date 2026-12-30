// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {EditorDrafts,scheduleDraftWrites} from '../src/services/editorDrafts';
import {CodeView} from '../src/components/code/CodeView';
import {BUILTIN} from '../src/languages/builtin';

it('keeps empty edits, scopes by file and language, and reindexes after deletion',()=>{
  const drafts=new EditorDrafts();
  drafts.edit(0,'python','old');
  drafts.edit(1,'python','',12);
  drafts.edit(1,'rust','fn broken(',3);
  const before=drafts.snapshot();
  drafts.removeFile(0);
  expect(drafts.get(0,'python')).toMatchObject({text:'',caret:0});
  expect(drafts.get(0,'rust')).toMatchObject({text:'fn broken(',caret:3});
  const restored=new EditorDrafts(JSON.parse(JSON.stringify(before)),2);
  expect(restored.get(0,'python')?.text).toBe('old');
  restored.edit(1,'rust',null);
  expect(restored.size()).toBe(2);
  expect(new EditorDrafts(before,1).size()).toBe(1);
  expect(new EditorDrafts(undefined,2).size()).toBe(0);
});

it('checkpoints continuous edits and flushes pending text on pagehide',()=>{
  vi.useFakeTimers();
  const drafts=new EditorDrafts();
  const write=vi.fn(()=>drafts.snapshot());
  const stop=scheduleDraftWrites(drafts,write);
  try{
    drafts.edit(0,'python','a');
    vi.advanceTimersByTime(200);
    drafts.edit(0,'python','ab');
    vi.advanceTimersByTime(50);
    expect(write).toHaveReturnedWith([expect.objectContaining({text:'ab'})]);
    drafts.edit(0,'python','abc');
    window.dispatchEvent(new Event('pagehide'));
    vi.advanceTimersByTime(300);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveLastReturnedWith([expect.objectContaining({text:'abc'})]);
  }finally{stop();vi.useRealTimers();}
});

it('restores the caret without applying, preserves a rejected draft and clears after success',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}));
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const drafts=new EditorDrafts([{file:0,language:'python',text:'x = 2',caret:3}],1);
  const apply=vi.fn().mockImplementationOnce(()=>{throw Error('Rejected conversion');});
  const render=async(key:string)=>act(async()=>root.render(<CodeView key={key}
    lang={BUILTIN.find(l=>l.id==='python')!} files={['main.py']} lines={[{text:'x = 1'}]}
    recovered={drafts.get(0,'python')} onDraftChange={(text,pos)=>drafts.edit(0,'python',text,pos)}
    onApply={apply} onSaveSource={()=>{}} activeLine={-1} warnings={[]} onSelectFile={()=>{}}/>));
  const click=async(label:string)=>act(async()=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label)!.click());
  try{
    await render('first');
    expect(host.querySelector('textarea')?.selectionStart).toBe(3);
    expect(apply).not.toHaveBeenCalled();
    await click('Apply to blocks');
    expect(drafts.get(0,'python')?.text).toBe('x = 2');
    expect(host.textContent).toContain('Rejected conversion');
    await click('Apply to blocks');
    expect(drafts.size()).toBe(0);
    drafts.edit(0,'python','x = 3');
    await render('second');
    await click('Revert');
    expect(drafts.size()).toBe(0);
    expect(host.querySelector('textarea')?.value).toBe('x = 1');
  }finally{act(()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});

it('keeps attachment ranges separate from code files and rejects stale recovery',()=>{
  const store=new EditorDrafts();
  const file={path:'notes.txt',text:'one\r\ntwo'};
  const region={start:0,end:5,line:1,last:1,kind:'Text',title:'one'};
  store.editRegion(1,file,region,'one\n');
  expect(store.size()).toBe(0);
  store.editRegion(1,file,region,'',4);
  store.removeFile(0);
  expect(store.region(1)?.text).toBe('');
  store.removeAttachment(0);
  const data=JSON.parse(JSON.stringify(store.regionSnapshot()));
  const recovered=new EditorDrafts([],0,data,[file]);
  expect(recovered.region(0)).toMatchObject({text:'',caret:0,original:'one\r\n'});
  expect(new EditorDrafts([],0,data,[{...file,text:'changed'}]).size()).toBe(0);
  expect(new EditorDrafts([],0,data,[{...file,path:'different'}]).size()).toBe(0);
  recovered.editRegion(0,file,region,null);
  expect(recovered.size()).toBe(0);
});
