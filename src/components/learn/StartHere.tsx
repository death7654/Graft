import { useState } from 'react';

const KEY = 'graft-start-hidden';
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** Three steps for a first visit. It can be hidden, and stays hidden. */
export default function StartHere({ onExample, onRun, onStep, onGuide, canRun }: {
  onExample: () => void; onRun: () => void; onStep: () => void; onGuide: () => void; canRun: boolean;
}) {
  const [hidden, setHidden] = useState(read);
  if (hidden) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem(KEY, '1'); } catch { /* shows again next time */ } };
  return (
    <section className="start-here" aria-label="Getting started">
      <b>New to coding?</b>
      <ol>
        <li><button onClick={onExample}>Load an example</button></li>
        <li><button onClick={onRun} disabled={!canRun}>Run it</button></li>
        <li><button onClick={onStep} disabled={!canRun}>Follow it line by line</button></li>
      </ol>
      <button className="quiet" onClick={onGuide}>What do the blocks do?</button>
      <button className="quiet" onClick={hide}>Hide</button>
    </section>
  );
}
