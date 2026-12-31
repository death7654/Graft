import { useState } from 'react';
import type { PanelId } from '../../types';
import { ICONS, Icon } from './Icons';

export { ICONS, Icon };

interface Props { order: PanelId[]; active: PanelId | null; titles: Record<PanelId, string>; onSelect: (id: PanelId) => void }

const GROUPS: { name: string; items: [PanelId, string][] }[] = [
  { name: 'Start', items: [['learn', 'Learn'], ['tasks', 'Practice'], ['files', 'My files'], ['projects', 'Projects']] },
  { name: 'See it run', items: [['exec', 'Step through'], ['mem', 'Variables'], ['console', 'Output']] },
  { name: 'Improve', items: [['quality', 'Code tips'], ['bigo', 'Speed']] },
];
const MORE: [PanelId, string][] = [['udf', 'My functions'], ['native', 'Native run'], ['lang', 'Languages'], ['theme', 'Appearance']];

/** Labelled navigation, grouped by what a learner is trying to do. Less common tools sit under More. */
export function ActivityBar({ active, titles, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const showMore = open || MORE.some(([id]) => id === active);
  const item = ([id, label]: [PanelId, string]) => (
    <button key={id} title={titles[id]} aria-label={label} aria-pressed={id === active} onClick={() => onSelect(id)}>
      <Icon d={ICONS[id]} size={17} /><span>{label}</span>
    </button>
  );
  return (
    <nav className="navbar" aria-label="Views">
      {GROUPS.map((g) => <div key={g.name} role="group" aria-label={g.name}><h2>{g.name}</h2>{g.items.map(item)}</div>)}
      <div>
        <button className="more" aria-expanded={showMore} aria-label="More tools" onClick={() => {
          if(showMore&&active&&MORE.some(([id])=>id===active))onSelect(active);
          setOpen(!showMore);
        }}><b aria-hidden="true">{showMore ? '−' : '+'}</b><span>More tools</span></button>
        {showMore && MORE.map(item)}
      </div>
    </nav>
  );
}
