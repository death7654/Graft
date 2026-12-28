// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { it, expect, vi } from 'vitest';
import { Coach } from '../src/components/learn/Coach';
import { ComplexityPanel } from '../src/components/analysis/Panels';
import { analyzeComplexity } from '../src/analysis/complexity';
import { runProgram } from '../src/engine/interpreter';
import { parseLines } from '../src/languages/parser';
import { BUILTIN } from '../src/languages/builtin';

it('steps, checks a prediction and renders a growth chart', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const seek = vi.fn();
  const program = parseLines('x = 2\nprint(x)', BUILTIN[0]).prog!;
  act(() => root.render(<Coach steps={runProgram(program)} index={-1} onSeek={seek} onView={vi.fn()} onSample={vi.fn()} complexity="O(1)" />));
  const click = (label: string) => act(() => [...host.querySelectorAll('button')].find(b => b.textContent?.includes(label))!.click());
  click('Next step');
  expect(seek).toHaveBeenCalledWith(0);
  const field = host.querySelector('input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '2');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  click('Check');
  expect(host.textContent).toContain('Correct!');
  expect(seek).toHaveBeenCalledWith(1);
  act(() => root.render(<ComplexityPanel c={analyzeComplexity(program)} steps={2}/>));
  expect(host.querySelector('polyline')?.getAttribute('points')).toContain('128,12');
  act(() => root.unmount());
  host.remove();
});

import { feedback } from '../src/components/learn/ChallengePanel';
it('pinpoints the first differing line and extra output', () => {
  expect(feedback('1\n2', '1\n4', true)).toContain('Line 2');
  expect(feedback('1', '1\n2', true)).toContain('stopping condition');
  expect(feedback('1', '1', false)).toContain('loop');
  expect(feedback('1', '1', true)).toBe('');
});
