import { useState } from 'react';

export interface MenuItem { label: string; onClick: () => void; kbd?: string; checked?: boolean }
export interface Menu { label: string; items: MenuItem[] }

export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <nav className="menubar" onMouseLeave={() => setOpen(null)}>
      <strong className="brand">Blockly IDE</strong>
      {menus.map((m, i) => (
        <div key={m.label} className="menu">
          <button className={open === i ? 'on' : ''} onClick={() => setOpen(open === i ? null : i)} onMouseEnter={() => open !== null && setOpen(i)}>{m.label}</button>
          {open === i && <div className="dropdown">{m.items.map((it) => (
            <button key={it.label} onClick={() => { it.onClick(); setOpen(null); }}>
              <span>{it.checked !== undefined && (it.checked ? '✓ ' : '\u2003')}{it.label}</span>{it.kbd && <kbd>{it.kbd}</kbd>}
            </button>))}</div>}
        </div>
      ))}
    </nav>
  );
}
