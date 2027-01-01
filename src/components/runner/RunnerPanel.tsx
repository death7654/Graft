import {isDataset} from '../../services/dataset';
import { useEffect,useRef,useState } from 'react';
import {importedEntry,nativeInputs} from '../../languages/sourceTree';
import type { CodeLine } from '../../types';
import {nativeFindings,type Finding} from '../../services/diagnostics';
import {Problems} from './Problems';
import {sameOutput,breakpointLines} from './runtime';
import {debugStep,onDebugPause,type DebugPause,type DebugAction, canRunNative, installedRuntimeTools, runNative, type RunResult, onRunOutput, stopNative } from '../../services/tauriBridge';

interface Config { containerImage?:string; command: string; flags: string; libs: string; compiled: boolean; timeout: number; project?: boolean }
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

/** Splits on spaces; quotes keep a part together. */
const split = (s: string) => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

export function RunnerPanel({ original, sources, langId, entry, lines, expected, onError, stdin, onStdin, extra }: { original?:string; sources: { path: string; text: string }[]; extra: { name: string; content: string }[]; stdin: string; onStdin: (s: string) => void; langId: string; entry: string; lines: CodeLine[]; expected?: string; onError: (blockId: string) => void }) {
  const [choice, setSourcePath] = useState<string>();
  const sourcePath = choice ?? importedEntry(langId,sources,original)?.path ?? '';
  const runnable = sources.filter(f=>!isDataset(f.path));
  const source = runnable.find(f => f.path === sourcePath);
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
    setResult(null);setError('');
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const [points,setPoints]=useState('');
  const [condition,setCondition]=useState('');
  const [paused,setPaused]=useState<DebugPause>();
  const [runFiles,setRunFiles]=useState<ReadonlyMap<string,string>>();
  const [issues,setIssues]=useState<Finding[]>([]);
  const [ran,setRan]=useState<{sourcePath:string;sources:typeof sources;extra:typeof extra;code:string;entry:string;expected?:string;stdin:string}>();
  const isolated=cfg.containerImage!==undefined;
  const image=typeof cfg.containerImage==='string'?cfg.containerImage.trim():'';
  const canDebug=!isolated&&['c','cpp'].includes(langId)&&cfg.compiled&&!cfg.project&&/(^|[\\/])clang(\+\+)?(\.exe)?$/i.test(cfg.command.trim());
  const debug=canDebug&&points.trim()!=='';
  const breaks=debug?breakpointLines(points,code):[];
  const session=useRef('');
  useEffect(()=>()=>{if(session.current){session.current='';void stopNative();}},[]);
  const resume=async(action:DebugAction)=>{
    if(!paused)return;
    try{await debugStep(paused.ticket,action);setPaused(old=>old===paused?undefined:old);}
    catch(e){setError(String(e));}
  };
  // Approval is scoped to the exact immutable project and command, for one run only.
  const [approved,approve] = useState<{cfg:Config;stdin:string;points:string;condition:string;code:string;entry:string;sourcePath:string;sources:typeof sources;extra:typeof extra}>();
  const trusted = approved?.cfg === cfg && approved.stdin===stdin && approved.points===points && approved.condition===condition && approved.code === code && approved.entry === entry &&
    approved.sourcePath === sourcePath && approved.sources === sources && approved.extra === extra;
  const run = async () => {
    if (!trusted || busy) return;
    approve(undefined);
    setBusy(true); setError(''); setResult(null); setLive('');
    setRunFiles(undefined);setIssues([]);setRan({code,entry,expected,stdin,sourcePath,sources,extra});
    let unpause:(()=>void)|undefined;
    let off: (() => void) | undefined;
    try {
      const id=crypto.randomUUID();
      session.current=id;
      off = await onRunOutput((chunk) => setLive((s) => (s + chunk).slice(-65536)));
      if(session.current!==id)return;
      if(debug){
        unpause=await onDebugPause(snapshot=>{
          if(snapshot.session!==id||session.current!==id)return;
          setPaused(snapshot);
          const top=snapshot.frames[0];
          const file=top?.source?.path?.replace(/\\/g,'/');
          if(!source&&file?.endsWith('/'+entry.replace(/\\/g,'/'))){
            const block=lines[top.line-1]?.blockId;
            if(block)onError(block);
          }
        });
        if(session.current!==id)return;
      }
      const {attachments,flags}=nativeInputs(langId,sources,original,source,extra);
      const done: RunResult = await runNative({ containerImage:isolated?image:undefined,debug:debug?{session:id,lines:breaks,condition}:undefined,code, entry: source?.path ?? entry, project: !!cfg.project, command: cfg.command.trim(), flags: [...split(cfg.flags),...(cfg.compiled&&!cfg.project?flags:[])], libs: split(cfg.libs), compiled: cfg.compiled, stdin, timeoutSecs: cfg.timeout, extra: attachments });
      if(session.current!==id)return;
      setResult(done);
      if(done.code!==0&&done.stderr){
        const findings=nativeFindings(done.stderr,done.stage==='compile'?'compiler':'runtime',
          [source?.path??entry,...attachments.map(f=>f.name)],langId);
        if(!source)for(const issue of findings){
          if(issue.file===entry&&issue.line)issue.blockId=lines[issue.line-1]?.blockId;
        }
        const captured=new Map<string,string>([[source?.path??entry,code]]);
        const wanted=new Set(findings.map(f=>f.file));
        for(const f of attachments)if(wanted.has(f.name))captured.set(f.name,f.content);
        setRunFiles(captured);
        setIssues(findings);
        const first=findings.find(f=>f.severity==='error'&&f.blockId);
        if(first?.blockId)onError(first.blockId);
      }
    }catch(e){setError(String(e));}
    finally{
      session.current='';
      unpause?.();off?.();setPaused(undefined);setBusy(false);
    }
  };

  if (!canRunNative()) return <p className="hint">Native run needs the desktop app.</p>;
  return (
    <div className="list form">
      {!!runnable.length && <label>Run from
        <select disabled={busy} value={source?.path ?? ''} onChange={e => { setSourcePath(e.target.value); setResult(null); }}>
          <option value="">Generated blocks</option>
          {runnable.map(f => <option key={f.path} value={f.path}>{f.path}</option>)}
        </select>
      </label>}
      {source && <p className="hint">Runs the imported source tree in a temporary folder. Block edits are separate. Only run code you trust.</p>}
      <fieldset disabled={busy} style={{display:'contents'}}>
      <label>Preset
        <select value={presets.some((p) => p.command === cfg.command) ? cfg.command : ''} onChange={(e) => { const p = presets.find((x) => x.command === e.target.value); if (p) update(p); }}>
          <option value="">Custom</option>
          {presets.filter((p) => p.command).map((p) => <option key={p.command} value={p.command}>{p.command}</option>)}
        </select></label>
      {!isolated&&presets.some(p=>p.command)&&<>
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
      <label>Execution environment
        <select disabled={busy} value={isolated?'docker':'host'}
          onChange={e=>update({containerImage:e.target.value==='docker'?'':undefined})}>
          <option value="host">Host · trusted code only</option>
          <option value="docker">Docker · offline Linux container</option>
        </select>
      </label>
      {isolated&&<>
        <label>Local image<input value={cfg.containerImage} placeholder="e.g. python:3.13-alpine"
          onChange={e=>update({containerImage:e.target.value})}/></label>
        <p className="hint">Choose a trusted local image containing your tool, /bin/sh and cp. Graft never pulls an image or retries on the host. Debugging is unavailable here.</p>
      </>}
      <label>{isolated?'Tool name in image':'Compiler or interpreter (name or full path)'}<input value={cfg.command} onChange={(e) => update({ command: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={cfg.compiled} onChange={(e) => update({ compiled: e.target.checked })} /> Compiles to a binary (uses -o)</label>
      <label>Flags<input value={cfg.flags} onChange={(e) => update({ flags: e.target.value })} /></label>
      <label>{cfg.compiled ? 'Libraries (after the source file)' : 'Program arguments'}<input value={cfg.libs} onChange={(e) => update({ libs: e.target.value })} /></label>
      <label>Time limit (seconds)<input type="number" min={1} max={60} value={cfg.timeout} onChange={(e) => update({ timeout: Number(e.target.value) || 5 })} /></label>
      <label>Input (stdin)<textarea rows={3} value={stdin} onChange={(e) => onStdin(e.target.value)} /></label>
      {canDebug&&<>
        <label>LLDB breakpoints (entry lines)
          <input disabled={busy} placeholder="e.g. 4, 12 · blank for normal run" value={points} onChange={e=>setPoints(e.target.value)}/>
        </label>
        {debug&&<>
          <label>Condition for all breakpoints<input disabled={busy} maxLength={256} value={condition} placeholder="Optional, e.g. i == 3" onChange={e=>setCondition(e.target.value)}/></label>
          <p className="hint">Runs lldb-dap from PATH with debug symbols and optimization off. Conditions can run code. Each pause expires after five minutes.</p>
          {(!breaks.length||stdin)&&<p role="alert">Enter up to 32 valid line numbers and clear stdin.</p>}
        </>}
      </>}
      </fieldset>
      <p className="hint">{isolated
        ?'No network. Staged files are read-only. Changes in the container are discarded. Compilation and execution share one timeout, 1 CPU and 1 GiB of memory.'
        :'Native programs and build scripts can access local files and the network with your permissions. Windows limits each managed process group to 2 GiB.'}</p>
      <label className="check"><input type="checkbox" checked={trusted} disabled={busy}
        onChange={e=>approve(e.target.checked?{cfg,stdin,points,condition,code,entry,sourcePath,sources,extra}:undefined)} />
        I reviewed these files and this command. Confirm once more in the system dialog.</label>
      <button className="primary" disabled={!trusted || (isolated&&!image) || (debug&&(!breaks.length||!!stdin)) || busy || !code.trim() || !cfg.command.trim()} onClick={() => void run()}>{busy ? paused?'Paused':'Running...' : debug?'Compile and debug':'Compile and run'}</button>
      {paused&&<>
        <strong role="status">{paused.reason} · line {paused.frames[0]?.line}</strong>
        <div className="row" style={{flexWrap:'wrap'}}>
          {(['continue','next','stepIn','stepOut'] as const).map((action,i)=>
            <button key={action} className="btn" onClick={()=>void resume(action)}>{['Continue','Step over','Step into','Step out'][i]}</button>)}
        </div>
        <details open><summary>Locals</summary>
          <pre className="console">{paused.locals.map(v=>v.name+' = '+v.value+(v.type?' ('+v.type+')':'')).join('\n')||'No locals'}</pre>
        </details>
        <details open><summary>Call stack</summary>
          <pre className="console">{paused.frames.map(f=>f.name+' · '+(f.source?.name??'?')+':'+f.line).join('\n')}</pre>
        </details>
      </>}
      {busy && <><button className="btn" onClick={() => void stopNative()}>Stop</button><pre className="console">{live}</pre></>}
      {!source && ran?.code===code && ran.entry===entry && ran.stdin===stdin && ran.expected===expected && expected !== undefined && result?.stage === 'run' && result.code===0 && new TextEncoder().encode(result.stdout).length<65536 && <>
        <p className={sameOutput(result.stdout, expected) ? 'hint' : 'err small'}>{sameOutput(result.stdout, expected) ? 'Matches the simulator.' : 'Differs from the simulator, which printed:'}</p>
        {!sameOutput(result.stdout, expected) && <pre className="console">{expected || '(nothing)'}</pre>}
      </>}
      {error && <p className="err small">{error}</p>}
      {result && <>
        <p className="hint">{result.stage === 'compile' ? 'Compile failed' : `Exited with ${result.code ?? 'no code'}`}</p>
        {issues.length>0&&<Problems files={runFiles} items={issues} jump={!source&&ran?.code===code&&ran.entry===entry&&
          ran.sourcePath===sourcePath&&ran.sources===sources&&ran.extra===extra?onError:undefined}/>}
        {result.stdout && <pre className="console">{result.stdout}</pre>}
        {result.stderr && <pre className="console">{result.stderr}</pre>}
      </>}
    </div>
  );
}
