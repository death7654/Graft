import { useRef, type PointerEvent, type ReactNode } from 'react';

interface Props { blocks: ReactNode; code: ReactNode; swapped: boolean; split: number; onSplit: (v: number) => void }

/** Both panes stay mounted; a swap only flips flex order, so Blockly keeps its scroll, zoom and selection. */
export function SplitView({ blocks, code, swapped, split, onSplit }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const start = (e: PointerEvent) => {
    e.preventDefault();
    const el = ref.current!; const r = el.getBoundingClientRect(); const col = getComputedStyle(el).flexDirection.startsWith('column');
    const move = (m: globalThis.PointerEvent) => { const x = col ? (m.clientY - r.top) / r.height : (m.clientX - r.left) / r.width; onSplit(Math.min(0.8, Math.max(0.2, swapped ? 1 - x : x))); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <div ref={ref} className={`split ${swapped ? 'swapped' : ''}`}>
      <div className="pane" style={{ flexBasis: `${split * 100}%` }}>{blocks}</div>
      <div className="divider" onPointerDown={start} role="separator" aria-orientation="vertical" aria-label="Resize panes" />
      <div className="pane grow">{code}</div>
    </div>
  );
}
