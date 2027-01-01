// @vitest-environment jsdom
import { act } from 'react';
import * as Blockly from 'blockly';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from '../src/App';
import * as draftStorage from '../src/services/drafts';
vi.mock('@tauri-apps/api/window',()=>({
  getCurrentWindow:()=>({isMaximized:async()=>false,onResized:async()=>()=>{},
    close:async()=>{},minimize:async()=>{},toggleMaximize:async()=>{}}),
}));
const handoff=vi.hoisted(()=>vi.fn());
vi.mock('@tauri-apps/api/core',async importOriginal=>{
  const core=await importOriginal<typeof import('@tauri-apps/api/core')>();
  return {...core,isTauri:()=>true,invoke:(...args:Parameters<typeof core.invoke>)=>
    args[0]==='workspace_ready'?Promise.resolve(handoff(args[0])):core.invoke(...args)};
});

it('mounts the studio with the Blockly canvas, switches languages and opens Big O', { timeout: 15000 }, async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({ x: 0, y: 0, width: 50, height: 20 }) });
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', { configurable: true, value: () => 50 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: () => ({ measureText: (s: string) => ({ width: s.length * 7 }) }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const checkpoint=vi.spyOn(draftStorage,'saveDraft').mockResolvedValue(undefined);
  handoff.mockImplementation(()=>!!host.querySelector('.blocklySvg'));
  try {
    await act(async () => root.render(<App />));
    expect(host.querySelector('.blocklySvg')).toBeTruthy();
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}});
    await vi.waitFor(()=>expect(handoff).toHaveBeenCalledWith('workspace_ready'));
    expect(handoff).toHaveReturnedWith(true);
    const workspace=Blockly.getMainWorkspace() as Blockly.WorkspaceSvg;
    const code=host.querySelector<HTMLTextAreaElement>('.ed-input')!;
    const print=workspace.getBlocksByType('print',false)[0];
    const highlight=vi.spyOn(workspace,'highlightBlock');
    const line=code.value.split('\n').find(row=>row.includes('print('))!;
    expect(line).toBeTruthy();
    await act(async()=>{
      const offset=code.value.indexOf(line);
      code.setSelectionRange(offset,offset+line.length);
      code.click();
    });
    await vi.waitFor(()=>expect(highlight).toHaveBeenCalledWith(print.id));
    expect(host.querySelector('.ln.active code')?.textContent).toBe(line);
    const first=workspace.getTopBlocks(true)[0];
    await act(async()=>{
      const selected=vi.fn((event:Blockly.Events.Abstract)=>event.type===Blockly.Events.SELECTED&&
        (event as Blockly.Events.Selected).newElementId===first.id);
      workspace.addChangeListener(selected);
      try{
        Blockly.common.setSelected(first);
        await vi.waitFor(()=>expect(selected).toHaveReturnedWith(true));
      }finally{workspace.removeChangeListener(selected);}
    });
    expect(host.querySelector('.ln.active code')?.textContent).toBe(code.value.split('\n')[0]);
    highlight.mockRestore();
    const flyout=workspace.getFlyout()!;
    const originalScale=workspace.scale;
    try{
      workspace.setScale(0.3);
      flyout.show([{kind:'block',type:'print'}]);
      expect(flyout.getWorkspace().getTopBlocks(false)).toHaveLength(1);
      expect(flyout.getWorkspace().scale).toBeCloseTo(1.15);
      expect(workspace.scale).toBeCloseTo(0.3);
    }finally{
      flyout.hide();
      workspace.setScale(originalScale);
    }
    expect(host.querySelector('[aria-label="Fit all blocks"]')).toBeTruthy();
    expect(host.querySelector('[aria-label="Reset zoom and center blocks"]')).toBeTruthy();
    await act(async()=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Light')!.click());
    for(const [label,id] of [['Paper','paper'],['Midnight','midnight'],['Dark','dark-plus'],['Light','light-plus']]){
      await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button.item')).find(b=>b.textContent?.startsWith(label))!.click());
      expect(document.documentElement.dataset.theme).toBe(id);
      expect(localStorage.getItem('theme')).toBe(id);
      expect(workspace.getTheme().name).toContain(id);
    }
    const popup=document.createElement('div');
    popup.className='blocklyWidgetDiv';
    document.body.append(popup);
    const menu=host.querySelector<HTMLButtonElement>('.menu > button')!;
    await act(async()=>menu.click());
    const portal=document.body.querySelector('.graft-menu-layer')!;
    expect(portal.parentElement).toBe(document.body);
    expect(document.body.classList.contains('graft-menu-open')).toBe(true);
    expect(portal.contains(document.activeElement)).toBe(true);
    expect(popup.hasAttribute('inert')).toBe(true);
    await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'})));
    const items=portal.querySelectorAll('[role=menuitem]');
    expect(document.activeElement).toBe(items[1%items.length]);
    await act(async()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
    expect(document.activeElement).toBe(menu);
    expect(document.body.classList.contains('graft-menu-open')).toBe(false);
    expect(popup.hasAttribute('inert')).toBe(false);
    popup.remove();
    const toolbar=async(label:string)=>act(async()=>{
      host.querySelector<HTMLButtonElement>('button[aria-label="'+label+'"]')!.click();
    });
    const originalBlocks=workspace.getAllBlocks(false).map(block=>block.id).sort();
    const depth=workspace.getUndoStack().length;
    await toolbar('Clear all blocks');
    expect(workspace.getUndoStack()).toHaveLength(depth);
    await toolbar('Tap again to clear all blocks');
    expect(workspace.getAllBlocks(false)).toHaveLength(0);
    expect(workspace.getUndoStack()).toHaveLength(depth+1);
    await toolbar('Undo');
    expect(workspace.getAllBlocks(false).map(block=>block.id).sort()).toEqual(originalBlocks);
    await toolbar('Redo');
    expect(workspace.getAllBlocks(false)).toHaveLength(0);
    await toolbar('Undo');
    const projectAction=async(label:string)=>{
      await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.menu > button')).find(b=>b.textContent==='File')!.click());
      await act(async()=>Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find(b=>b.textContent?.startsWith(label))!.click());
    };
    const fileName=()=>host.querySelector<HTMLInputElement>('[aria-label="File name"]')!.value;
    const initialName=fileName();
    await act(async()=>host.querySelector<HTMLButtonElement>('button[title="New file"]')!.click());
    const addedName=fileName();
    expect(addedName).not.toBe(initialName);
    await projectAction('Undo project: add file');
    expect(fileName()).toBe(initialName);
    await projectAction('Redo project: add file');
    expect(fileName()).toBe(addedName);
    await projectAction('Undo project: add file');
    const toggle=host.querySelector<HTMLButtonElement>('.output-toggle')!;
    for(const expanded of ['false','true']){
      await act(async()=>toggle.click());
      expect(toggle.getAttribute('aria-expanded')).toBe(expanded);
      expect(!!host.querySelector('.live-output pre')).toBe(expanded==='true');
    }
    await act(async()=>host.querySelector<HTMLButtonElement>('.open-guide')!.click());
    expect(host.querySelector('.guide')).toBeTruthy();
    await act(async()=>host.querySelector<HTMLButtonElement>('dialog header button')!.click());
    const layouts = host.querySelectorAll<HTMLButtonElement>('.display-picker button');
    expect(layouts).toHaveLength(3);
    for (const index of [0, 2, 1]) {
      await act(async () => layouts[index].click());
      expect(layouts[index].getAttribute('aria-pressed')).toBe('true');
      expect(host.querySelector('.blocklySvg')).toBeTruthy();
    }
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Programming language"]')!;
    await act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}));});
    expect(host.querySelector('[aria-label="Search project"]')).toBeTruthy();
    await act(async()=>host.querySelector<HTMLButtonElement>('dialog button')!.click());
    await act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'L',ctrlKey:true,shiftKey:true}));});
    expect(host.querySelector('[aria-label="Learning lab"]')).toBeTruthy();
    for(const button of host.querySelectorAll<HTMLButtonElement>('.studio-lab > nav button')) {
      await act(async()=>button.click());
      expect(button.getAttribute('aria-pressed')).toBe('true');
    }
    const guide=host.querySelector('.guide')!;
    expect(guide.querySelector('textarea')).toBeTruthy();
    const clickGuide=async(label:string)=>act(async()=>Array.from(guide.querySelectorAll('button')).find(b=>b.textContent?.startsWith(label))!.click());
    await clickGuide('Check answer');
    expect(guide.querySelector('[role=status]')?.textContent).toContain('line 1');
    await clickGuide('Show solution');
    expect(guide.querySelector('ol li')).toBeTruthy();
    await act(async()=>host.querySelector<HTMLButtonElement>('dialog header button')!.click());
    for (const id of ['cpp', 'r', 'java','csharp','typescript', 'python']) {
      await act(async () => {
        select.value = id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(select.value).toBe(id);
      if(id==='cpp'){
        await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Run"]')!.click());
        const dialog=host.querySelector<HTMLDialogElement>('.start-point')!;
        expect(dialog.open).toBe(true);
        expect(workspace.getBlocksByType('program_entry',false)).toHaveLength(0);
        dialog.open=false;
      }
    }
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Speed"]')!.click());
    expect(host.textContent).toContain('What if the input doubles?');
    let editor = host.querySelector<HTMLTextAreaElement>('[aria-label="Code editor"]')!;
    const source = 'def unfinished(\n# keep this comment';
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, source);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async()=>window.dispatchEvent(new Event('pagehide')));
    const stored=checkpoint.mock.calls.at(-1)![0];
    expect(stored.editors).toEqual([expect.objectContaining({file:stored.active,language:'python',text:source})]);
    expect(JSON.stringify(stored.files)).not.toContain('def unfinished');
    expect(host.querySelector('[aria-label="Local code drafts"]')?.textContent).toContain('1 local draft');
    await act(async()=>{
      select.value='javascript';
      select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Code editor"]')!.value).not.toBe(source);
    const drafts=host.querySelector<HTMLSelectElement>('[aria-label="Local code drafts"]')!;
    await act(async()=>{
      drafts.value='0';
      drafts.dispatchEvent(new Event('change',{bubbles:true}));
    });
    editor=host.querySelector<HTMLTextAreaElement>('[aria-label="Code editor"]')!;
    expect(select.value).toBe('python');
    expect(editor.value).toBe(source);
    expect(host.textContent).toContain('Restored draft');
    const startNew=async()=>{
      await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.menu > button')).find(b=>b.textContent==='File')!.click());
      await act(async()=>Array.from(document.querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find(b=>b.textContent==='New workspace')!.click());
    };
    await startNew();
    expect(host.querySelector('.reset-workspace')?.textContent).toContain('unsaved changes');
    await act(async()=>host.querySelector<HTMLButtonElement>('.reset-workspace .btn')!.click());
    expect(editor.value).toBe(source);
    const save = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Save as source');
    await act(async () => save!.click());
    expect(host.querySelector('[aria-label="Local code drafts"]')).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('.text-source')?.value).toBe(source);
    const clickText=async(name:string)=>act(async()=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name)!.click());
    await clickText('Source blocks');
    expect(host.querySelector('.region pre')?.textContent).toBe(source);
    await clickText('Edit block');
    const block=host.querySelector<HTMLTextAreaElement>('[aria-label="Edit source block"]')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(block,'print(24)');
      block.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>host.querySelector<HTMLButtonElement>('.source-regions')!.parentElement!.querySelector<HTMLButtonElement>('p button')!.click());
    const regions=host.querySelector<HTMLSelectElement>('[aria-label="Local code drafts"]')!;
    expect(regions.textContent).toContain('source block');
    await act(async()=>{
      regions.value='0';
      regions.dispatchEvent(new Event('change',{bubbles:true}));
    });
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Edit source block"]')?.value).toBe('print(24)');
    await clickText('Apply edit');
    expect(host.querySelector('[aria-label="Local code drafts"]')).toBeNull();
    await clickText('Plain text');
    expect(host.querySelector<HTMLTextAreaElement>('.text-source')?.value).toBe('print(24)');
    await clickText('Try language pack');
    expect(host.querySelector('.source-regions')).toBeNull();
    await startNew();
    await act(async()=>host.querySelector<HTMLButtonElement>('.reset-workspace .primary')!.click());
    expect(host.querySelector('.reset-workspace')).toBeNull();
    expect(localStorage.getItem('graft-project-name')).toBe('my-project');
    const recent=JSON.parse(localStorage.getItem('graft-recent')!)[0];
    expect(recent.project.files.length).toBeGreaterThan(0);
    expect(host.querySelector<HTMLTextAreaElement>('.ed-input')?.value).not.toContain('print(24)');
  } finally {
    act(() => root.unmount());
    host.remove();
    checkpoint.mockRestore();
    handoff.mockReset();
    vi.unstubAllGlobals();
  }
});
