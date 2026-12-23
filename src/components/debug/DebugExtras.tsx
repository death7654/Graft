import { useEffect, useState } from 'react';
import type { MemorySnapshot } from '../../types';
import { breakpoints, changed } from './breakpoints';

export function DebugExtras({ mem, input, onInput }: { mem?: MemorySnapshot; input: string; onInput: (s: string) => void }) {
  const [watch, setWatch] = useState('');
  const [, redraw] = useState(0);
  useEffect(() => { const f = () => redraw((n) => n + 1); window.addEventListener(changed, f); return () => window.removeEventListener(changed, f); }, []);
  const value = (name: string) => {
    const v = mem?.variables.find((x) => x.name === name);
    if (!v) return 'not set';
    const list = mem?.heap.find((h) => h.id === v.ref);
    return list ? `[${list.items.join(', ')}]` : v.value;
  };
  return (
    <div className="list form">
      <label>Program input (read in order)<textarea rows={2} value={input} onChange={(e) => onInput(e.target.value)} /></label>
      <label>Watch (names, comma separated)<input value={watch} onChange={(e) => setWatch(e.target.value)} /></label>
      {watch.split(',').map((w) => w.trim()).filter(Boolean).map((w) => <p key={w}>{w} = {value(w)}</p>)}
      <p className="hint">{breakpoints.size} breakpoint(s). Right-click a block to add or remove one.</p>
    </div>
  );
}
