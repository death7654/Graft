// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from '../src/App';

it('mounts the studio with the Blockly canvas, switches languages and opens Big O', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({ x: 0, y: 0, width: 50, height: 20 }) });
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', { configurable: true, value: () => 50 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: () => ({ measureText: (s: string) => ({ width: s.length * 7 }) }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    expect(host.querySelector('.blocklySvg')).toBeTruthy();
    const layouts = host.querySelectorAll<HTMLButtonElement>('.display-picker button');
    expect(layouts).toHaveLength(3);
    for (const index of [0, 2, 1]) {
      await act(async () => layouts[index].click());
      expect(layouts[index].getAttribute('aria-pressed')).toBe('true');
      expect(host.querySelector('.blocklySvg')).toBeTruthy();
    }
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Programming language"]')!;
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}});
    await act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}));});
    expect(host.querySelector('[aria-label="Search project"]')).toBeTruthy();
    await act(async()=>host.querySelector<HTMLButtonElement>('dialog button')!.click());
    await act(async()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'L',ctrlKey:true,shiftKey:true}));});
    expect(host.querySelector('[aria-label="Learning lab"]')).toBeTruthy();
    for(const button of host.querySelectorAll<HTMLButtonElement>('.studio-lab > nav button')) {
      await act(async()=>button.click());
      expect(button.getAttribute('aria-pressed')).toBe('true');
    }
    await act(async()=>host.querySelector<HTMLButtonElement>('dialog header button')!.click());
    for (const id of ['cpp', 'r', 'java','csharp','typescript', 'python']) {
      await act(async () => {
        select.value = id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(select.value).toBe(id);
    }
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Big-O"]')!.click());
    expect(host.textContent).toContain('What if the input doubles?');
    const editor = host.querySelector<HTMLTextAreaElement>('[aria-label="Code editor"]')!;
    const source = 'def unfinished(\n# keep this comment';
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, source);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Save as source');
    await act(async () => save!.click());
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
    await clickText('Apply edit');
    await clickText('Plain text');
    expect(host.querySelector<HTMLTextAreaElement>('.text-source')?.value).toBe('print(24)');
    await clickText('Try language pack');
    expect(host.querySelector('.source-regions')).toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
