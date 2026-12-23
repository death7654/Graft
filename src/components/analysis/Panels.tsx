import type { Complexity } from '../../analysis/complexity';
import type { Concept, Line } from '../../analysis/explain';
import type { Issue } from '../../analysis/lint';

const F: [string, string, (n: number) => number][] = [
  ['O(1)', 'Same work however big the input is.', () => 1], ['O(log n)', 'Halves the problem each step, like binary search.', (n) => Math.log2(n)],
  ['O(n)', 'Work grows in step with the input.', (n) => n], ['O(n log n)', 'Typical for good sorting.', (n) => n * Math.log2(n)],
  ['O(n²)', 'A loop inside a loop. Doubling n quadruples the work.', (n) => n * n], ['O(n³)', 'Three nested loops. Gets slow fast.', (n) => n ** 3], ['O(2ⁿ)', 'Doubles with each extra item. Only usable for tiny inputs.', (n) => 2 ** n],
];
const NAMES = ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)', 'O(n²)', 'O(n³)', 'O(2ⁿ)'];

export function ComplexityPanel({ c, steps }: { c: Complexity; steps: number }) {
  // the nearest curve on the chart; none when the cost could not be worked out
  const idx = c.unknown ? -1 : c.exp ? 6 : c.degree === 0 ? (c.log ? 1 : 0) : c.degree < 1 || (c.degree === 1 && !c.log) ? 2 : c.degree < 2 ? 3 : c.degree === 2 ? 4 : 5;
  const W = 230, H = 120, N = 16, YMAX = 64;
  const path = (f: (n: number) => number) => Array.from({ length: N }, (_, i) => { const n = i + 1; return `${i ? 'L' : 'M'}${(i / (N - 1)) * W},${H - Math.min(f(n) / YMAX, 1) * H}`; }).join('');
  return (
    <div>
      <div className="chips"><div><span>Time</span><b>{c.time}</b></div><div><span>Space</span><b>{c.space}</b></div></div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Growth curves">
        {F.map(([, , f], i) => i !== idx && <path key={i} d={path(f)} fill="none" stroke="var(--line)" strokeWidth="1.5" />)}
        {idx >= 0 && <path d={path(F[idx][2])} fill="none" stroke="var(--acc)" strokeWidth="2.5" />}
      </svg>
      <div className="meta">Input size n grows to the right, work grows upward.</div>
      <div className="lbl">Growth rates</div>
      {F.map(([name, what], i) => <div key={name} className={`rate ${i === idx ? 'on' : ''}`}><b>{NAMES[i]}</b><span>{what}</span></div>)}
      <div className="lbl">Loops found</div>
      {c.loops.length ? c.loops.map((l) => <div key={l.id} className="rate"><b>{l.text}</b><span>{l.grows ? 'Grows with the input.' : 'Fixed count, so constant work.'}</span></div>) : <div className="empty">No loops or recursion, so the work never grows.</div>}
      <div className="lbl">Measured</div>
      <div className="empty">This run took {steps} steps.{c.time === 'O(1)' && c.loops.length > 0 && ' Try replacing a loop count with a variable to see O(n).'}</div>
    </div>
  );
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
