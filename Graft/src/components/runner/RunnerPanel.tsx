import { useState } from 'react';
import { createRunRequest, defaultSettings, errorBlock, explainError, fileText, sameOutput, type BuiltFile, type NativeConfig, type RunSettings } from '../../engine/native';
import { canRunNative, runNative, type RunResult, onRunOutput, stopNative } from '../../services/tauriBridge';

interface Props {
  langId: string; config: NativeConfig | null; files: BuiltFile[]; expected: string; stdin: string;
  onStdin: (s: string) => void; onError: (blockId: string) => void;
  /** Set for packs that did not ship with Graft: the text whose approval lets them run. */
  approval?: string;
}

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } };

export function RunnerPanel({ langId, config, files, expected, stdin, onStdin, onError, approval }: Props) {
  const [live, setLive] = useState('');
  const key = `graft-runner-${langId}`;
  const presets = config?.presets ?? [];
  const [cfg, setCfg] = useState<RunSettings>(() => {
    try { return { ...defaultSettings(config), ...JSON.parse(read(key) ?? '{}') }; } catch { return defaultSettings(config); }
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState('');
  const [trusted, setTrusted] = useState(() => read(`graft-trust-${langId}`));
  const needsTrust = approval !== undefined && trusted !== approval;
  const project = !!config?.project;
  const payload = files.map((f) => ({ path: f.path, content: fileText(f) }));
  const request = createRunRequest(config, cfg, payload, stdin);

  const update = (patch: Partial<RunSettings>) => {
    const next = { ...cfg, ...patch }; setCfg(next); write(key, JSON.stringify(next));
  };
  const trust = () => { write(`graft-trust-${langId}`, approval!); setTrusted(approval!); };
  const run = async () => {
    if (needsTrust) return;
    setBusy(true); setError(''); setResult(null); setLive('');
    let off: (() => void) | undefined;
    try {
      off = await onRunOutput((chunk) => setLive((s) => (s + chunk).slice(-65536)));
      const done = await runNative(request);
      setResult(done);
      if (done.code !== 0) {
        const id = errorBlock(done.stderr, files, config?.errorLine);
        if (id) onError(id);
      }
    } catch (e) { setError(explainError(e, cfg.command)); }
    off?.();
    setBusy(false);
  };

  if (!canRunNative()) return <p className="hint">Native run needs the desktop app.</p>;
  const field = { display: 'block', width: '100%', boxSizing: 'border-box' as const, marginBottom: 8 };
  return (
    <div className="list">
      <label>Preset
        <select style={field} value={presets.some((p) => p.command === cfg.command) ? cfg.command : ''} onChange={(e) => { const i = presets.findIndex((x) => x.command === e.target.value); if (i >= 0) update(defaultSettings(config, i)); }}>
          <option value="">Custom</option>
          {presets.map((p) => <option key={p.command} value={p.command}>{p.command}</option>)}
        </select></label>
      <label>Compiler or interpreter (name or full path)<input style={field} value={cfg.command} onChange={(e) => update({ command: e.target.value })} /></label>
      {!project && <label><input type="checkbox" checked={cfg.compiled} onChange={(e) => update({ compiled: e.target.checked })} /> Compiles to a binary</label>}
      <label>{project ? 'Build arguments' : 'Flags'}<input style={field} value={cfg.flags} onChange={(e) => update({ flags: e.target.value })} /></label>
      <label>{project ? 'Program arguments' : cfg.compiled ? 'Libraries (after the source file)' : 'Program arguments'}<input style={field} value={cfg.libs} onChange={(e) => update({ libs: e.target.value })} /></label>
      <label>Time limit (seconds)<input style={field} type="number" min={1} max={60} value={cfg.timeout} onChange={(e) => update({ timeout: Number(e.target.value) || 5 })} /></label>
      <label>Input (stdin)<textarea style={field} rows={3} value={stdin} onChange={(e) => onStdin(e.target.value)} /></label>
      {project && <div>{files.map((f) => <details key={f.path}><summary>{f.path}</summary><pre className="console">{fileText(f)}</pre></details>)}</div>}
      {needsTrust && <div>
        <p className="err small">This language pack did not come with Graft. Running it executes its code on your computer with your permissions. Only continue if you trust where it came from.</p>
        <pre className="console">{[request.build, request.run].filter(Boolean).map((s) => [s!.program ?? request.artifact, ...s!.args].join(' ')).join('\n')}</pre>
        <button className="item link" onClick={trust}>I trust this pack</button>
      </div>}
      <button className="item link" disabled={busy || needsTrust || !files[0]?.lines.length} onClick={() => void run()}>{busy ? 'Running…' : cfg.compiled || project ? 'Compile and run' : 'Run'}</button>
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
