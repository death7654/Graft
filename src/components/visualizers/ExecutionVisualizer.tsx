import type { ExecutionStep } from '../../types';

export function ExecutionVisualizer({ steps, idx, speed, onSpeed }: { steps: ExecutionStep[]; idx: number; speed: number; onSpeed: (v: number) => void }) {
  const cur = steps[idx]; const done = Math.max(idx + 1, 0);
  return (
    <div className="exec">
      <div className="now">{cur ? cur.label : 'Press Run or Step to begin.'}</div>
      <div className="meta">Step {done} of {steps.length}</div>
      <div className="bar"><i style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} /></div>
      <div className="lbl">Call stack</div>
      {(cur?.stack ?? ['—']).map((f, i) => <div key={i} className="frame" style={{ marginLeft: i * 10 }}>{f}</div>)}
      <div className="lbl">Recent steps</div>
      <ol className="trace">{steps.slice(0, done).slice(-5).map((s) => <li key={s.index}>{s.label}</li>)}</ol>
      <label className="speed">Speed<input type="range" min={1} max={10} value={speed} onChange={(e) => onSpeed(+e.target.value)} /></label>
    </div>
  );
}
