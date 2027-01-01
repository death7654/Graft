import type { ExecutionStep } from '../../types';

interface Props { steps: ExecutionStep[]; idx: number; speed: number; onSpeed: (v: number) => void; onSeek: (i: number) => void }

export function ExecutionVisualizer({ steps, idx, speed, onSpeed, onSeek }: Props) {
  const cur = steps[idx]; const done = Math.max(idx + 1, 0);
  return (
    <div className="exec">
      <div className="now">{cur ? cur.label : 'Press Run or Step to begin.'}</div>
      <div className="meta">Step {done} of {steps.length}</div>
      <input className="scrub" type="range" min={0} max={steps.length} value={done} disabled={!steps.length} aria-label="Jump to step"
        onChange={(e) => onSeek(+e.target.value - 1)} style={{ ['--p' as string]: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
      <div className="lbl">Call stack</div>
      {(cur?.stack ?? ['main']).map((f, i) => <div key={i} className="frame" style={{ marginLeft: i * 10 }}>{f}</div>)}
      <div className="lbl">Recent steps</div>
      {done ? <ol className="trace">{steps.slice(Math.max(0,done-5),done).map((s) => <li key={s.index}><button className="btn" onClick={()=>onSeek(s.index)}>{s.label}</button></li>)}</ol> : <div className="empty">Nothing has run yet.</div>}
      <label className="speed">Speed<input type="range" min={1} max={10} value={speed} onChange={(e) => onSpeed(+e.target.value)} /><b>{speed}×</b></label>
    </div>
  );
}
