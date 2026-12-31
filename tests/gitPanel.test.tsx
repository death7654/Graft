// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi,afterEach} from 'vitest';
import {GitDialog} from '../src/components/project/GitPanel';
import {localGit,type GitRepo} from '../src/services/tauriBridge';

const repo:GitRepo={session:42,root:'/fixture',branch:'main',history:'a123 start',
  changes:[{xy:'MM',path:'test.py',conflict:false}]};
const preview={text:'diff for review',revision:'version1',blocked:null};
afterEach(()=>vi.restoreAllMocks());

async function setup(data:GitRepo){
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:vi.fn(),configurable:true});
  vi.spyOn(localGit,'pick').mockResolvedValue(data);
  vi.spyOn(localGit,'close').mockResolvedValue(null);
  const review=vi.spyOn(localGit,'review').mockResolvedValue(preview);
  const apply=vi.spyOn(localGit,'apply').mockResolvedValue({...repo,changes:[]});
  const host=document.createElement('div');
  const root=createRoot(host);
  const button=(label:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label)!;
  const click=async(label:string)=>{await act(async()=>button(label).click());};
  act(()=>root.render(<GitDialog dirty close={vi.fn()}/>));
  await click('Choose repository');
  return {button,click,apply,review,host,finish:()=>act(()=>root.unmount())};
}

it('requires an explicit review and invalidates stale actions',async()=>{
  const ui=await setup(repo);
  try{
    expect(ui.host.textContent).toContain('Unsaved Graft edits');
    await ui.click('Working diff');
    expect(ui.apply).not.toHaveBeenCalled();
    ui.apply.mockRejectedValueOnce(Error('Repository changed'));
    await ui.click('Stage file');
    expect(ui.apply).toHaveBeenCalledWith(42,'stage','test.py','version1','');
    expect(ui.host.textContent).toContain('Repository changed');
    expect(ui.button('Stage file')).toBeUndefined();
    await ui.click('Staged diff');
    await ui.click('Unstage file');
    expect(ui.host.textContent).toContain('Working tree clean');
  }finally{ui.finish();}
  expect(localGit.close).toHaveBeenCalledWith(42);
});

it('blocks marker-bearing resolutions and commits during conflicts',async()=>{
  const ui=await setup({...repo,changes:[...repo.changes,{path:'merge',xy:'UU',conflict:true}]});
  try{
    ui.review.mockResolvedValue({...preview,blocked:'Conflict markers remain'});
    await ui.click('Review conflict');
    expect(ui.button('Review staged (1)').disabled).toBe(true);
    expect(ui.button('Stage resolution').disabled).toBe(true);
    expect(ui.host.textContent).toContain('Conflict markers remain');
    expect(ui.apply).not.toHaveBeenCalled();
  }finally{ui.finish();}
});

it('requires a staged preview and nonempty message to commit',async()=>{
  const ui=await setup(repo);
  try{
    await ui.click('Review staged (1)');
    expect(ui.review).toHaveBeenCalledWith(42,'commit','');
    expect(ui.button('Commit all staged locally').disabled).toBe(true);
    const input=ui.host.querySelector('label input')!;
    act(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Message');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await ui.click('Commit all staged locally');
    expect(ui.apply).toHaveBeenCalledWith(42,'commit','','version1','Message');
  }finally{ui.finish();}
});
