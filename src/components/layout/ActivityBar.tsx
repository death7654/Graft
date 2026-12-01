import { useState } from 'react';
import type { PanelId } from '../../types';
import { ICONS, Icon } from './Icons';

export { ICONS, Icon };

interface Props { order: PanelId[]; active: PanelId | null; titles: Record<PanelId, string>; onSelect: (id: PanelId) => void; onReorder: (o: PanelId[]) => void }

/** Icons can be dragged to reorder; this never touches Blockly's own drag handling. */
export function ActivityBar({ order, active, titles, onSelect, onReorder }: Props) {
  const [drag, setDrag] = useState<PanelId | null>(null);
  const [over, setOver] = useState<PanelId | null>(null);
  const drop = (t: PanelId) => { if (drag && drag !== t) { const o = order.filter((x) => x !== drag); o.splice(order.indexOf(t), 0, drag); onReorder(o); } setDrag(null); setOver(null); };
  return (
    <nav className="activity" aria-label="Views">
      {order.map((id) => (
        <button key={id} draggable title={titles[id]} aria-label={titles[id]} aria-pressed={id === active} className={`${id === active ? 'on' : ''} ${over === id && drag !== id ? 'over' : ''}`}
          onClick={() => onSelect(id)} onDragStart={() => setDrag(id)} onDragEnd={() => { setDrag(null); setOver(null); }}
          onDragOver={(e) => { e.preventDefault(); setOver(id); }} onDrop={() => drop(id)}>
          <Icon d={ICONS[id]} />
        </button>))}
    </nav>
  );
}
