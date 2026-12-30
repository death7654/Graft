import { useState } from 'react';
import {nativeInputs} from '../../languages/sourceTree';
import type { CodeLine } from '../../types';
import { canRunNative, installedRuntimeTools, runNative, type RunResult, onRunOutput, stopNative } from '../../services/tauriBridge';

interface Config { command: string; flags: string; libs: string; compiled: boolean; timeout: number; project?: boolean }
const c = (command: string, flags = '', libs = '', compiled = false): Config => ({ command, flags, libs, compiled, timeout: 5 });

/** Commands live here and in the user's settings, never in language packs, so a downloaded pack cannot choose what runs. */
const runners = import.meta.glob('../../languages/modules/*/runner.ts', { eager: true, import: 'default' }) as Record<string, Config[]>;
const PRESETS: Record<string, Config[]> = {
  ...Object.fromEntries(Object.entries(runners).map(([path, config]) => [path.split('/').slice(-2)[0], config])),
  c: [c('gcc', '-std=c99 -Wall -O2', '-lm', true), c('clang', '-std=c99 -Wall -O2', '-lm', true)],
  cpp: [c('g++', '-std=c++17 -Wall -O2', '', true), c('clang++', '-std=c++17 -Wall -O2', '', true)],
  python: [c('python3', '-u'), c('python', '-u'), c('pypy3', '-u')],
  javascript: [c('node'), c('deno', 'run'), c('bun')],
  rust: [{ ...c('cargo', 'run --quiet'), timeout: 60, project: true }],
  lua: [c('lua'), c('luajit'), c('lua5.4'), c('lua54')],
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

export function RunnerPanel({ original, sources, langId, entry, lines, expected, onError, stdin, onStdin, extra }: { original?:string; sources: { path: string; text: string }[]; extra: { name: string; content: string }[]; stdin: string; onStdin: (s: string) => void; langId: string; entry: string; lines: CodeLine[]; expected?: string; onError: (blockId: string) => void }) {
  const [sourcePath, setSourcePath] = useState('');
  const source = sources.find(f => f.path === sourcePath);
  const code = source?.text ?? lines.map((l) => l.text).join('\n');
  const [live, setLive] = useState('');
  const key = `graft-runner-${langId}`;
  const presets = Object.prototype.hasOwnProperty.call(PRESETS, langId) ? PRESETS[langId] : [c('')];
  const [cfg, setCfg] = useState<Config>(() => {
    try { return { ...presets[0], ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return presets[0]; }
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState('');
  const [searching,setSearching]=useState(false);
  const [tools,setTools]=useState<Config[]>();
  const [discoveryError,setDiscoveryError]=useState('');
  const findTools=async()=>{
    setSearching(true);
    setDiscoveryError('');
    try{
      const found=await installedRuntimeTools(langId);
      const matches:Config[]=[];
      for(const [name,path] of found){
        const preset=presets.find(p=>p.command===name);
        if(!preset)continue;
        const libs=name==='clang'&&/clang\.exe$/i.test(path)?'':preset.libs;
        matches.push({...preset,command:path,libs});
      }
      setTools(matches);
    }catch(e){setTools(undefined);setDiscoveryError(String(e));}
    finally{setSearching(false);}
  };

  const update = (patch: Partial<Config>) => {
    const next = { ...cfg, ...patch }; setCfg(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  // Approval is scoped to the exact immutable project and command, for one run only.
  const [approved,approve] = useState<{cfg:Config;code:string;entry:string;sourcePath:string;sources:typeof sources;extra:typeof extra}>();
  const trusted = approved?.cfg === cfg && approved.code === code && approved.entry === entry &&
    approved.sourcePath === sourcePath && approved.sources === sources && approved.extra === extra;
  const run = async () => {
    if (!trusted || busy) return;
    approve(undefined);
    setBusy(true); setError(''); setResult(null); setLive('');
    let off: (() => void) | undefined;
    try {
      off = await onRunOutput((chunk) => setLive((s) => (s + chunk).slice(-65536)));
      const {attachments,flags}=nativeInputs(langId,sources,original,source,extra);
      const done: RunResult = await runNative({ code, entry: source?.path ?? entry, project: !!cfg.project, command: cfg.command.trim(), flags: [...split(cfg.flags),...(cfg.compiled&&!cfg.project?flags:[])], libs: split(cfg.libs), compiled: cfg.compiled, stdin, timeoutSecs: cfg.timeout, extra: attachments });
      setResult(done);
      // main.c:12: (compilers, node, lua) or main.py", line 12
      const rows = done.stderr.split('\n').filter((r) => /main\.\w+("?, line |:)\d+/.test(r));
      const row = entry.endsWith('.py') ? rows[rows.length - 1] : rows.find((r) => r.includes('error')) ?? rows[0];
      if (!source && row && done.code !== 0) {
        for (let i = Number(/main\.\w+(?:"?, line |:)(\d+)/.exec(row)![1]) - 1; i >= 0; i--) {
          const id = lines[i]?.blockId; if (id) { onError(id); break; }
        }
      }
    } catch (e) { setError(String(e)); }
    off?.();
    setBusy(false);
  };

  if (!canRunNative()) return <p className="hint">Native run needs the desktop app.</p>;
  return (
    <div className="list form">
      {!!sources.length && <label>Run from
        <select disabled={busy} value={source?.path ?? ''} onChange={e => { setSourcePath(e.target.value); setResult(null); }}>
          <option value="">Generated blocks</option>
          {sources.map(f => <option key={f.path} value={f.path}>{f.path}</option>)}
        </select>
      </label>}
      {source && <p className="hint">Runs the imported source tree in a temporary folder. Block edits are separate. Only run code you trust.</p>}
      <label>Preset
        <select value={presets.some((p) => p.command === cfg.command) ? cfg.command : ''} onChange={(e) => { const p = presets.find((x) => x.command === e.target.value); if (p) update(p); }}>
          <option value="">Custom</option>
          {presets.filter((p) => p.command).map((p) => <option key={p.command} value={p.command}>{p.command}</option>)}
        </select></label>
      {presets.some(p=>p.command)&&<>
        <button type="button" className="btn" disabled={busy||searching} onClick={()=>void findTools()}>
          {searching?'Searching...':'Find installed tools'}
        </button>
        {discoveryError&&<p role="alert" className="err small">{discoveryError}</p>}
        {tools?.length===0&&<p role="status" className="hint">No matching tools found. Enter a full path below.</p>}
        {!!tools?.length&&<>
          <label>Installed tools
            <select disabled={busy||searching} value={tools.some(t=>t.command===cfg.command)?cfg.command:''}
              onChange={e=>{
                const tool=tools.find(t=>t.command===e.target.value);
                if(tool){update(tool);approve(undefined);setResult(null);setError('');}
              }}>
              <option value="" disabled>Choose an executable</option>
              {tools.map(tool=><option key={tool.command} value={tool.command}>{tool.command}</option>)}
            </select>
          </label>
          <p className="hint">Choosing a tool loads its preset. Review the path and flags before running. Versions have not been checked.</p>
        </>}
      </>}
      <label>Compiler or interpreter (name or full path)<input value={cfg.command} onChange={(e) => update({ command: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={cfg.compiled} onChange={(e) => update({ compiled: e.target.checked })} /> Compiles to a binary (uses -o)</label>
      <label>Flags<input value={cfg.flags} onChange={(e) => update({ flags: e.target.value })} /></label>
      <label>{cfg.compiled ? 'Libraries (after the source file)' : 'Program arguments'}<input value={cfg.libs} onChange={(e) => update({ libs: e.target.value })} /></label>
      <label>Time limit (seconds)<input type="number" min={1} max={60} value={cfg.timeout} onChange={(e) => update({ timeout: Number(e.target.value) || 5 })} /></label>
      <label>Input (stdin)<textarea rows={3} value={stdin} onChange={(e) => onStdin(e.target.value)} /></label>
      <p className="hint">Native programs and build scripts can access local files and the network with your permissions. Windows limits each managed process group to 2 GiB.</p>
      <label className="check"><input type="checkbox" checked={trusted} disabled={busy}
        onChange={e=>approve(e.target.checked?{cfg,code,entry,sourcePath,sources,extra}:undefined)} />
        I trust these files and this command for one run</label>
      <button className="primary" disabled={!trusted || busy || !code.trim() || !cfg.command.trim()} onClick={() => void run()}>{busy ? 'Running…' : 'Compile and run'}</button>
      {busy && <><button className="btn" onClick={() => void stopNative()}>Stop</button><pre className="console">{live}</pre></>}
      {!source && expected !== undefined && result?.stage === 'run' && <>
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
