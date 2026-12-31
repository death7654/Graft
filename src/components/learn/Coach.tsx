import { useState } from 'react';
import type { ExecutionStep, PanelId } from '../../types';
import { SAMPLES } from '../../languages/samplePrograms';

interface Props {
  steps: ExecutionStep[]; index: number; onSeek: (i: number) => void;
  onView: (panel: PanelId) => void; onSample: (i: number) => void;
  explanation?: string; complexity: string;
}

export function Coach({ steps, index, onSeek, onView, onSample, explanation, complexity }: Props) {
  const [guess, setGuess] = useState('');
  const [result, setResult] = useState('');
  const current = steps[index];
  const next = steps[index + 1];
  const output = current?.output ?? [];
  const print = steps.findIndex((s, i) => i > index && s.output.length > output.length);
  const check = () => {
    const answer = steps[print].output[output.length];
    setResult(guess.trim() === answer ? 'Correct! Follow the highlighted block.' : 'The next output is ' + answer + '. Step back and compare the values.');
    setGuess('');
    onSeek(print);
  };
  return <section className="coach">
    <div className="lesson">
      <div className="eyebrow">Guided trace <span>{index + 1} / {steps.length}</span></div>
      <progress aria-label="Trace position" value={index + 1} max={steps.length || 1}/>
      <h2>{current ? current.label : 'Follow the program'}</h2>
      <p>{explanation ?? (next ? 'Step through the blocks and watch each line change the program.' : 'Build a program or try a sample below.')}</p>
      <div className="coach-actions">
        <button className="btn" disabled={index < 0} onClick={() => { setResult(''); onSeek(index - 1); }}>Back</button>
        <button className="primary" disabled={!steps.length} onClick={() => { setResult(''); onSeek(next ? index + 1 : -1); }}>{next ? 'Next step' : 'Start over'} &rarr;</button>
      </div>
    </div>
    {print >= 0 && <form onSubmit={e => { e.preventDefault(); check(); }}>
      <label htmlFor="prediction" className="lbl">Predict the next output</label>
      <div className="coach-actions"><input id="prediction" placeholder="Your answer" value={guess} onChange={e => setGuess(e.target.value)}/><button className="btn">Check</button></div>
    </form>}
    {result && <p role="status" className="now">{result}</p>}
    <div className="lbl">Explore this program</div>
    <button className="item" onClick={() => onView('bigo')}>How fast does it grow?<small>{complexity}</small></button>
    <button className="item" onClick={() => onView('mem')}>Inspect variables <small>{current?.memory.variables.length ?? 0}</small></button>
    <button className="item" onClick={() => onView('tasks')}>Practice challenges <small>&rarr;</small></button>
    <div className="lbl">Try a sample</div>
    {SAMPLES.map((s, i) => <button key={s.title} className="sample-row" onClick={() => onSample(i)}><span>0{i + 1}</span>{s.title}</button>)}
  </section>;
}
