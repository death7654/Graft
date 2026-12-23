import { useState } from 'react';

/** Add a challenge by adding a row: what to do and the exact output expected. */
const TASKS = [
  { title: 'Print the even numbers below 20', out: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18].join('\n') },
  { title: 'Print the sum of 1 to 100', out: '5050' },
  { title: 'Print the squares of 1 to 5', out: '1\n4\n9\n16\n25' },
  { title: 'Count down from 5 to 1', out: '5\n4\n3\n2\n1' },
];

export function ChallengePanel({ output, looped }: { output: string; looped: boolean }) {
  const [i, setI] = useState(0);
  const [checked, setChecked] = useState<boolean | null>(null);
  return (
    <div className="list form">
      {TASKS.map((t, n) => <button key={t.title} className={`item ${n === i ? 'on' : ''}`} onClick={() => { setI(n); setChecked(null); }}>{t.title}</button>)}
      <button className="primary" onClick={() => setChecked(looped && output.trim() === TASKS[i].out)}>Check my blocks</button>
      {checked !== null && <p className="hint">{checked ? 'Correct!' : 'Not yet. Use a loop and compare your output in the Console.'}</p>}
    </div>
  );
}
