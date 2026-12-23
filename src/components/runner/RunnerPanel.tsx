import { useState } from 'react';
import type { CodeLine } from '../../types';
import { canRunNative, runNative, type RunResult, onRunOutput, stopNative } from '../../services/tauriBridge';

interface Config { command: string; flags: string; libs: string; compiled: boolean; timeout: number; project?: boolean }
const c = (command: string, flags = '', libs = '', compiled = false): Config => ({ command, flags, libs, compiled, timeout: 5 });

/** Commands live here and in the user's settings, never in language packs, so a downloaded pack cannot choose what runs. */
const PRESETS: Record<string, Config[]> = {
  c: [c('gcc', '-std=c99 -Wall -O2', '-lm', true), c('clang', '-std=c99 -Wall -O2', '-lm', true)],
  cpp: [c('g++', '-std=c++17 -Wall -O2', '', true), c('clang++', '-std=c++17 -Wall -O2', '', true)],
  python: [c('python3', '-u'), c('python', '-u'), c('pypy3', '-u')],
  javascript: [c('node'), c('deno', 'run'), c('bun')],
  rust: [{ ...c('cargo', 'run --quiet'), timeout: 60, project: true }],
  lua: [c('lua'), c('luajit'), c('lua5.4')],
};

/** Same output, treating 5 and 5.0 (or C's rounded %g) as the same number. */
const sameOutput = (a: string, b: string) => {
  const x = a.trim().split(/\r?\n/), y = b.trim().split(/\r?\n/);
  return x.length === y.length && x.every((l, i) => {
    if (l === y[i]) return true;
    const p = Number(l), q = Number(y[i]);
    return l.trim() !== '' && y[i].trim() !== '' && Math.abs(p - q) <= 1e-5 * Math.max(Math.abs(p), Math.abs(q)) && !(Number.isInteger(p) && Number.isInteger(q) && p !== q);
  });
};

/** Splits on spaces; quotes keep a part together. */
const split = (s: string) => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

export function RunnerPanel({ langId, entry, lines, expected, onError, stdin, onStdin, extra }: { extra: { name: string; content: string }[]; stdin: string; onStdin: (s: string) => void; langId: string; entry: string; lines: CodeLine[]; expected: string; onError: (blockId: string) => void }) {
  const code = lines.map((l) => l.text).join('\n');
  const [live, setLive] = useState('');
  const key = `graft-runner-${langId}`;
  const presets = PRESETS[langId] ?? [c('')];
  const [cfg, setCfg] = useState<Config>(() => {
    try { return { ...presets[0], ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return presets[0]; }
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState('');

  const update = (patch: Partial<Config>) => {
    const next = { ...cfg, ...patch }; setCfg(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const run = async () => {
    setBusy(true); setError(''); setResult(null); setLive('');
    let off: (() => void) | undefined;
    try {
      off = await onRunOutput((chunk) => setLive((s) => (s + chunk).slice(-65536)));
      const done: RunResult = await runNative({ code, entry, project: !!cfg.project, command: cfg.command.trim(), flags: split(cfg.flags), libs: split(cfg.libs), compiled: cfg.compiled, stdin, timeoutSecs: cfg.timeout, extra });
      setResult(done);
      // main.c:12: (compilers, node, lua) or main.py", line 12
      const rows = done.stderr.split('\n').filter((r) => /main\.\w+("?, line |:)\d+/.test(r));
      const row = entry.endsWith('.py') ? rows[rows.length - 1] : rows.find((r) => r.includes('error')) ?? rows[0];
      if (row && done.code !== 0) {
        for (let i = Number(/main\.\w+(?:"?, line |:)(\d+)/.exec(row)![1]) - 1; i >= 0; i--) {
          const id = lines[i]?.blockId; if (id) { onError(id); break; }
        }
      }
    } catch (e) { setError(String(e)); }
    off?.();
    setBusy(false);
  };

  if (!canRunNative()) return <p className="hint">Native run needs the desktop app.</p>;
  const field = { display: 'block', width: '100%', boxSizing: 'border-box' as const, marginBottom: 8 };
  return (
    <div className="list">
      <label>Preset
        <select style={field} value={presets.some((p) => p.command === cfg.command) ? cfg.command : ''} onChange={(e) => { const p = presets.find((x) => x.command === e.target.value); if (p) update(p); }}>
          <option value="">Custom</option>
          {presets.filter((p) => p.command).map((p) => <option key={p.command} value={p.command}>{p.command}</option>)}
        </select></label>
      <label>Compiler or interpreter (name or full path)<input style={field} value={cfg.command} onChange={(e) => update({ command: e.target.value })} /></label>
      <label><input type="checkbox" checked={cfg.compiled} onChange={(e) => update({ compiled: e.target.checked })} /> Compiles to a binary (uses -o)</label>
      <label>Flags<input style={field} value={cfg.flags} onChange={(e) => update({ flags: e.target.value })} /></label>
      <label>{cfg.compiled ? 'Libraries (after the source file)' : 'Program arguments'}<input style={field} value={cfg.libs} onChange={(e) => update({ libs: e.target.value })} /></label>
      <label>Time limit (seconds)<input style={field} type="number" min={1} max={60} value={cfg.timeout} onChange={(e) => update({ timeout: Number(e.target.value) || 5 })} /></label>
      <label>Input (stdin)<textarea style={field} rows={3} value={stdin} onChange={(e) => onStdin(e.target.value)} /></label>
      <button className="item link" disabled={busy || !code.trim()} onClick={() => void run()}>{busy ? 'Running…' : 'Compile and run'}</button>
      {busy && <><button className="item link" onClick={() => void stopNative()}>Stop</button><pre className="console">{live}</pre></>}
      {result?.stage === 'run' && <>
        <p className={sameOutput(result.stdout, expected) ? 'hint' : 'err small'}>{sameOutput(result.stdout, expected) ? 'Matches the simulator.' : 'Differs from the simulator, which printed:'}</p>
        {!sameOutput(result.stdout, expected) && <pre className="console">{expected || '(nothing)'}</pre>}
      </>}
      {error && <p className="err small">{error}</p>}
      {result && <>
        <p className="hint">{result.stage === 'compile' ? 'Compile failed' : `Exited with ${result.code ?? 'no code'}`}</p>
        {result.stdout && <pre className="console">{result.stdout}</pre>}
        {result.stderr && <pre className="console">{result.stderr}</pre>}
      </>}
    </div>
  );
}
