import { useState } from 'react';

const tasks = [
  { title: 'Even numbers', goal: 'Print the even numbers from 0 through 18.', hint: 'Repeat ten times. Multiply the counter by two.', out: '0\n2\n4\n6\n8\n10\n12\n14\n16\n18' },
  { title: 'Running total', goal: 'Add the numbers from 1 through 100 and print the total once.', hint: 'Start at zero. Change the total inside the loop and print it after the loop.', out: '5050' },
  { title: 'Squares', goal: 'Print the squares of 1 through 5, one per line.', hint: 'Use the loop counter on both sides of a multiplication block.', out: '1\n4\n9\n16\n25' },
  { title: 'Countdown', goal: 'Count down from 5 to 1.', hint: 'Print the counter before decreasing it. Stop when it reaches zero.', out: '5\n4\n3\n2\n1' },
  { title: 'Powers of two', goal: 'Start with 1 and print six values, doubling each time.', hint: 'Set the value to twice itself after printing it.', out: '1\n2\n4\n8\n16\n32' },
  { title: 'Fibonacci', goal: 'Print the first eight Fibonacci numbers, starting with 0 and 1.', hint: 'Keep the previous two numbers. Save their sum before updating either one.', out: '0\n1\n1\n2\n3\n5\n8\n13' },
];
const legacy = 'graft-practice-v1';

export function feedback(expected: string, actual: string, looped: boolean) {
  if (!looped) return 'Add a loop to practice repetition.';
  const want = expected.split('\n'), got = actual.trimEnd().split('\n');
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (want[i] === got[i]) continue;
    if (want[i] === undefined) return 'The expected output ends before line ' + (i + 1) + '. Check your stopping condition.';
    return 'Line ' + (i + 1) + ' should show ' + want[i] + '. Your program printed ' + (got[i] || 'nothing') + '.';
  }
  return '';
}

export function ChallengePanel({output,looped,problem='',language}:{
  output:string;looped:boolean;problem?:string;language:string
}) {
  const key='graft-practice-v2:'+language;
  const [i, select] = useState(0);
  const [completed, setCompleted] = useState<number[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? localStorage.getItem(legacy) ?? '[]');
      return Array.isArray(saved) ? tasks.map((_, n) => n).filter(n => saved.includes(n)) : [];
    } catch { return []; }
  });
  const [checked, setChecked] = useState<{output:string;looped:boolean;problem:string}>();
  const result = problem||feedback(tasks[i].out, output, looped);
  const choose = (n: number) => { select(n); setChecked(undefined); };
  const check = () => {
    setChecked({output,looped,problem});
    if (result || completed.includes(i)) return;
    const next = [...completed, i];
    setCompleted(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* session only */ }
  };
  return <section className="practice">
    <div className="lesson">
      <div className="eyebrow">Loop practice <span>{completed.length} / {tasks.length}</span></div>
      <progress aria-label="Completed exercises" max={tasks.length} value={completed.length}/>
      <h2>{tasks[i].title}</h2><p>{tasks[i].goal}</p>
      <details key={i}><summary>Show a hint</summary><p>{tasks[i].hint}</p></details>
      <button className="primary" onClick={check}>Check my blocks</button>
    </div>
    {checked?.output === output && checked.looped === looped && checked.problem===problem && <div role="status" className="now">
      {result || 'Correct! Your loop produced the expected output.'}
      {!result && i + 1 < tasks.length && <button className="btn" onClick={() => choose(i + 1)}>Next exercise &rarr;</button>}
    </div>}
    <div className="lbl">Exercises</div>
    {tasks.map((t, n) => <button key={t.title} aria-pressed={i === n} className="sample-row" onClick={() => choose(n)}>
      <span>{completed.includes(n) ? '\u2713' : '0' + (n + 1)}</span>{t.title}
    </button>)}
  </section>;
}
