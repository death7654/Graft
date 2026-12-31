import { useState } from 'react';
import { growth } from '../../analysis/complexity';
import type { Complexity } from '../../analysis/complexity';
import type { Concept, Line } from '../../analysis/explain';
import type { Issue } from '../../analysis/lint';

export function ComplexityPanel({ c, steps, open }: { open?:()=>void; c: Complexity; steps: number }) {
  const [size, setSize] = useState(8);
  const end = growth(c, size * 2);
  const mid = growth(c, size);
  const chart = end && Number.isFinite(end) ? Array.from({ length: 81 }, (_, i) => {
    const work = growth(c, Math.max(1, size * i / 40)) ?? 0;
    return (i * 3 + 8) + ',' + (108 - 96 * (work / end));
  }).join(' ') : '';
  return <div>
    <div className="chips"><div><span>Time</span><b>{c.time}</b></div><div><span>Space</span><b>{c.space}</b></div></div>
    {open&&<button className="btn" onClick={open}>Measure growth and inspect hotspots</button>}
    <div className="lbl">What if the input doubles?</div>
    {chart && mid && end ? <>
      <svg viewBox="0 0 256 132" className="chart" role="img" aria-label={'Estimated work for ' + c.time}>
        {[12, 44, 76, 108].map(y => <path key={y} d={'M8 ' + y + ' H248'} stroke="var(--line)"/>)}
        <path d="M128 12V108" stroke="var(--mute)" strokeDasharray="3 4"/>
        <polyline points={chart} fill="none" stroke="var(--acc)" strokeWidth="2.5"/>
        <circle cx={128} cy={108 - 96 * (mid / end)} r="4" fill="var(--acc)"/>
        <g fill="var(--mute)" fontSize="10"><text x="8" y="124">1</text><text x="128" y="124" textAnchor="middle">{size}</text><text x="248" y="124" textAnchor="end">{2 * size}</text></g>
      </svg>
      <label className="scale">Input n = {size}<input type="range" min="2" max="32" value={size} onChange={e => setSize(+e.target.value)} /></label>
      <p className="now">From {size} to {size * 2} items, the model predicts {(end / mid).toLocaleString(undefined, { maximumFractionDigits: 2 })}&times; the work.</p>
    </> : <p className="hint">No reliable curve. Check loop progress, recursive arguments and external calls.</p>}
    <p className="meta">This estimate treats varying bounds as n. Actual runtime depends on the input and implementation.</p>
    <div className="lbl">Where the work happens</div>
    {c.loops.map(l => <div key={l.id} className="rate"><b>{l.text}</b><span>{l.text.includes('Unknown') ? 'Progress is unclear.' : l.grows ? 'Depends on input size.' : 'Fixed number of iterations.'}</span></div>)}
    <p>Simulator trace &middot; {steps} steps</p>
    <details><summary>How to read Big O</summary><p>Sequential loops take the larger growth rate. Nested loops multiply their counts. Halving the remaining input gives logarithmic growth. Space includes extra lists and recursive calls.</p></details>
  </div>;
}

export function QualityPanel({ q, onFocus }: { q: { issues: Issue[]; score: number }; onFocus: (id: string) => void }) {
  return (
    <div>
      <div className={`score ${q.score >= 90 ? 'good' : q.score >= 70 ? 'ok' : 'low'}`}><b>{q.score}</b><span>{q.issues.length ? `${q.issues.length} thing${q.issues.length > 1 ? 's' : ''} to look at` : 'Clean code. Nice work.'}</span></div>
      {q.issues.map((i, k) => (
        <button key={k} className="issue" onClick={() => onFocus(i.id)}><i className={`dot ${i.sev}`} /><span><b>{i.msg}</b><small>{i.fix}</small></span></button>))}
    </div>
  );
}

export function LearnPanel({ items, concepts, active, label, onFocus }: { items: Line[]; concepts: Concept[]; active?: string; label?: string; onFocus: (id: string) => void }) {
  return (
    <div>
      <div className="lbl" style={{ marginTop: 0 }}>Right now</div>
      <div className="now">{label ?? 'Press Run or Step to follow along.'}</div>
      <div className="lbl">In plain English</div>
      {items.map((l, i) => <button key={i} className={`step ${l.id === active ? 'on' : ''}`} style={{ paddingLeft: 8 + l.depth * 14 }} onClick={() => onFocus(l.id)}>{l.text}</button>)}
      <div className="lbl">Ideas in this program</div>
      {concepts.map((c) => <div key={c.name} className="rate"><b>{c.name}</b><span>{c.desc}</span></div>)}
    </div>
  );
}
