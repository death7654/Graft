import type { MemorySnapshot } from '../../types';

export function MemoryVisualizer({ mem, prev }: { mem?: MemorySnapshot; prev?: MemorySnapshot }) {
  if (!mem) return <div className="empty">Step through the program to see variables and heap objects.</div>;
  const total = 32;
  const previous=new Map(prev?.heap.map(h=>[h.id,h.items]));
  const holders=new Map<string,string[]>();
  for(const v of mem.variables)if(v.ref){
    const aliases=holders.get(v.ref)??[];
    aliases.push(v.name);holders.set(v.ref,aliases);
  }
  return (
    <div className="mem">
      <p className="hint">Simulated memory. Addresses are illustrative. Native process memory is unavailable in this view.</p>
      <table aria-label="Variables and scope"><thead><tr><th>Name</th><th>Type</th><th>Value</th><th>Scope</th></tr></thead>
        <tbody>{mem.variables.map((v) => <tr key={v.name} className={v.changed ? 'changed' : ''}>
          <td>{v.name}</td><td>{v.type}</td><td>{v.value}</td><td>{v.scope}</td></tr>)}</tbody></table>
      {mem.variables.map(v=>{
        if(v.pointerTarget)return <p className="memory-edge" key={v.name}>{v.name} → {v.pointerTarget} = {mem.variables.find(x=>x.name===v.pointerTarget)?.value??'out of scope'}</p>;
        if(v.value!=='moved'||v.type!=='list')return null;
        const old=prev?.variables.find(x=>x.name===v.name)?.ref;
        const destination=old&&holders.get(old)?.join(', ');
        return <p className="memory-edge" key={v.name}>{v.name} moved{destination?' to '+destination:''}. Assign it again before reading it.</p>;
      })}
      {mem.heap.map(h=>{
        const before=previous.get(h.id);
        return <div key={h.id} className="heapobj"><span className="addr">{holders.get(h.id)?.join(", ")}{holders.has(h.id)?" → ":""}{h.id}</span>
          {h.items.map((x,i)=>{
            const prior=before?.[i];
            const same=typeof x==='object'?typeof prior==='object'&&prior.ref===x.ref:prior===x;
            return <span key={i} className={`cell ${same?'':'changed'}`} title={h.id+'['+i+']'}>
              {typeof x==='object'?'→ '+x.ref:x}
            </span>;
          })}
        </div>;
      })}
      <small>{mem.slotsUsed} simulator slots in use</small>
      <div className="slots" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <i key={i} className={i < mem.slotsUsed ? 'used' : ''} />)}</div>
    </div>
  );
}
