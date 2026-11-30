import { useState } from 'react';
import type { PanelId } from '../../types';

export const ICONS = {
  exec: 'M12 8a4 4 0 014 4v3a4 4 0 01-8 0v-3a4 4 0 014-4z M9 5l2 3 M15 5l-2 3 M4 12h4 M16 12h4 M5 19l3-2 M19 19l-3-2',
  mem: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3 M15 2v3 M9 19v3 M15 19v3',
  console: 'M3 5h18v14H3z M7 10l3 2-3 2 M12 15h5',
  lang: 'M8 4C6 4 5 5 5 7v2c0 1-1 2-2 3 1 1 2 2 2 3v2c0 2 1 3 3 3 M16 4c2 0 3 1 3 3v2c0 1 1 2 2 3-1 1-2 2-2 3v2c0 2-1 3-3 3',
  theme: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 3a9 9 0 010 18z',
  learn: 'M12 3a6 6 0 00-3 11v3h6v-3a6 6 0 00-3-11z M10 21h4',
  quality: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z M9 12l2 2 4-4',
  bigo: 'M3 20h18 M3 20V4 M6 17c4 0 5-6 8-9 2-2 4-2 7-2',
  play: 'M7 4l13 8-13 8z', pause: 'M8 5v14 M16 5v14', step: 'M5 4l9 8-9 8z M18 4v16', reset: 'M4 12a8 8 0 102.5-5.8 M4 4v5h5',
};
export const Icon = ({ d, size = 20 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>);

interface Props { order: PanelId[]; active: PanelId | null; titles: Record<PanelId, string>; onSelect: (id: PanelId) => void; onReorder: (o: PanelId[]) => void }

/** Icons can be dragged to reorder; this never touches Blockly's own drag handling. */
export function ActivityBar({ order, active, titles, onSelect, onReorder }: Props) {
  const [drag, setDrag] = useState<PanelId | null>(null);
  const drop = (t: PanelId) => { if (drag && drag !== t) { const o = order.filter((x) => x !== drag); o.splice(order.indexOf(t), 0, drag); onReorder(o); } setDrag(null); };
  return (
    <nav className="activity" aria-label="Views">
      {order.map((id) => (
        <button key={id} draggable title={titles[id]} aria-label={titles[id]} aria-pressed={id === active} className={id === active ? 'on' : ''}
          onClick={() => onSelect(id)} onDragStart={() => setDrag(id)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(id)}>
          <Icon d={ICONS[id]} />
        </button>))}
    </nav>
  );
}
