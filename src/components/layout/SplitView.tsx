import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

interface Props { blocks: ReactNode; code: ReactNode; swapped: boolean; split: number; onSplit: (v: number) => void; single?: 'blocks' | 'code' | null }
const clamp = (v: number) => Math.min(0.8, Math.max(0.2, v));

/** Both panes stay mounted; a swap only flips flex order, so Blockly keeps its scroll, zoom and selection.
 *  `single` shows one pane at a time (phones) without ever unmounting the other. */
export function SplitView({ blocks, code, swapped, split, onSplit, single = null }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const start = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const h = e.currentTarget; h.setPointerCapture(e.pointerId);
    const el = ref.current!; const r = el.getBoundingClientRect(); const col = getComputedStyle(el).flexDirection.startsWith('column');
    const move = (m: globalThis.PointerEvent) => { const x = col ? (m.clientY - r.top) / r.height : (m.clientX - r.left) / r.width; onSplit(clamp(swapped ? 1 - x : x)); };
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  };
  const key = (e: KeyboardEvent) => {
    if(['Home','End','Enter'].includes(e.key)){
      e.preventDefault();
      onSplit(e.key==='Enter' ? 0.58 : (e.key==='Home')!==swapped ? 0.2 : 0.8);
      return;
    }
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -0.02 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 0.02 : 0;
    if (d) { e.preventDefault(); onSplit(clamp(split + (swapped ? -d : d))); }
  };
  return (
    <div ref={ref} className={`split ${swapped ? 'swapped' : ''} ${single ? `single single-${single}` : ''}`}>
      <div className="pane" style={single ? undefined : { flexBasis: `${split * 100}%` }}>{blocks}</div>
      <div className="divider" onPointerDown={start} onDoubleClick={() => onSplit(0.58)} onKeyDown={key} tabIndex={0} role="separator" aria-orientation="vertical"
        aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round((swapped?1-split:split)*100)} aria-valuetext={Math.round(split*100)+"% blocks"} aria-label="Resize panes (double-click to reset)" />
      <div className="pane grow">{code}</div>
    </div>
  );
}
