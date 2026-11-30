import type { MemorySnapshot } from '../../types';

export function MemoryVisualizer({ mem, prev }: { mem?: MemorySnapshot; prev?: MemorySnapshot }) {
  if (!mem) return <div className="empty">Step through the program to see variables and heap objects.</div>;
  const total = 32;
  return (
    <div className="mem">
      <table><thead><tr><th>Name</th><th>Type</th><th>Value</th><th>Scope</th></tr></thead>
        <tbody>{mem.variables.map((v) => <tr key={v.name} className={v.changed ? 'changed' : ''}>
          <td>{v.name}</td><td>{v.type}</td><td>{v.value}</td><td>{v.scope}</td></tr>)}</tbody></table>
      {mem.heap.map((h) => <div key={h.id} className="heapobj"><span className="addr">{h.id}</span>
        {h.items.map((x, i) => <span key={i} className={`cell ${(prev?.heap.find((p) => p.id === h.id)?.items.length ?? 0) <= i ? 'changed' : ''}`}>{x}</span>)}</div>)}
      <div className="slots" title={`${mem.slotsUsed} of ${total} slots`}>
        {Array.from({ length: total }, (_, i) => <i key={i} className={i < mem.slotsUsed ? 'used' : ''} />)}</div>
    </div>
  );
}
