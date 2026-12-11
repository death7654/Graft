import { useCallback, useEffect, useMemo, useState } from 'react';
import { BlocklyPane } from './components/blockly/BlocklyPane';
import { CodeView } from './components/code/CodeView';
import { ActivityBar } from './components/layout/ActivityBar';
import { ICONS, Icon } from './components/layout/Icons';
import { MenuBar, type Menu } from './components/layout/MenuBar';
import { SplitView } from './components/layout/SplitView';
import { ExecutionVisualizer } from './components/visualizers/ExecutionVisualizer';
import { MemoryVisualizer } from './components/visualizers/MemoryVisualizer';
import { runProgram } from './engine/interpreter';
import { useLanguagePacks } from './hooks/useLanguagePacks';
import { setCustomIndex, simLookup } from './languages/customInfo';
import { generate } from './languages/generator';
import { openTextFiles, packStore, saveText } from './services/tauriBridge';
import { THEMES } from './themes';
import { analyzeComplexity } from './analysis/complexity';
import { explain } from './analysis/explain';
import { lint } from './analysis/lint';
import { ComplexityPanel, LearnPanel, QualityPanel } from './components/analysis/Panels';
import type { PanelId, Stmt, WorkspaceLayout } from './types';

const DEFAULT_LAYOUT: WorkspaceLayout = { swapped: false, split: 0.58, dock: ['exec', 'mem', 'console', 'learn', 'quality', 'bigo', 'lang', 'theme'] };
const TITLES: Record<PanelId, string> = { exec: 'Run & Debug', mem: 'Memory', console: 'Console', learn: 'Learn', quality: 'Code Quality', bigo: 'Big-O', lang: 'Language', theme: 'Theme' };
const stored = () => { try { return localStorage.getItem('theme') ?? 'dark-plus'; } catch { return 'dark-plus'; } };
const storedLang = () => { try { return localStorage.getItem('graft-lang') ?? 'python'; } catch { return 'python'; } };
const MQ = '(max-width: 720px)';
const isMobile = () => typeof window !== 'undefined' && window.matchMedia(MQ).matches;

function useMobile() {
  const [m, setM] = useState(isMobile);
  useEffect(() => { const q = window.matchMedia(MQ); const f = () => setM(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return m;
}

export default function App() {
  const mobile = useMobile();
  const { langs, ready, problems, install, remove, isUser, isBuiltin } = useLanguagePacks();
  const [langId, setLangId] = useState(storedLang);
  const [themeId, setThemeId] = useState(stored);
  const [layout, setLayout] = useState<WorkspaceLayout>(DEFAULT_LAYOUT);
  const [view, setView] = useState<PanelId | null>(() => (isMobile() ? null : 'exec'));
  const [tab, setTab] = useState<'blocks' | 'code'>('blocks');
  const [program, setProgram] = useState<Stmt[]>([]);
  const [idx, setIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [load, setLoad] = useState<{ n: number; prog?: Stmt[] }>({ n: 0 });
  const [editor, setEditor] = useState<string | null>(null);
  const [editorErr, setEditorErr] = useState<string[]>([]);
  const [report, setReport] = useState<{ title: string; errors: string[]; warnings: string[] } | null>(null);
  const [toast, setToast] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [focus, setFocus] = useState<string>();

  const theme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];
  const lang = langs.find((l) => l.id === langId) ?? langs[0];
  useMemo(() => setCustomIndex(langs), [langs]); // analysis and the simulator look custom blocks up here
  const { lines, warnings } = useMemo(() => generate(program, lang), [program, lang]);
  const execution = useMemo(() => {
    try { return { steps: runProgram(program, 400, simLookup), error: '' }; }
    catch (error) {
      // A malformed or unsupported program must not crash the React render tree.
      return { steps: [] as ReturnType<typeof runProgram>, error: error instanceof Error ? error.message : 'Program execution failed' };
    }
  }, [program, langs]);
  const steps = execution.steps;
  useEffect(() => { if (execution.error) setToast(`Execution error: ${execution.error}`); }, [execution.error]);
  const cur = steps[idx];
  const cx = useMemo(() => analyzeComplexity(program), [program]);
  const q = useMemo(() => lint(program), [program, langs]);
  const ex = useMemo(() => explain(program), [program, langs]);
  const activeLine = cur ? lines.findIndex((l) => l.blockId === cur.blockId) : -1;

  useEffect(() => { setIdx(-1); setPlaying(false); }, [program]);
  useEffect(() => { try { localStorage.setItem('graft-lang', lang.id); } catch { /* storage unavailable */ } }, [lang.id]);
  useEffect(() => { void packStore.folder().then(setFolder); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 4500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme.id; try { localStorage.setItem('theme', theme.id); } catch { /* storage unavailable */ }
    let m = document.querySelector<HTMLMetaElement>('meta[name=theme-color]'); if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
    m.content = theme.swatch[0];
  }, [theme]);
  useEffect(() => { // phones need viewport-fit=cover for the safe-area padding used in the CSS
    let m = document.querySelector<HTMLMetaElement>('meta[name=viewport]'); if (!m) { m = document.createElement('meta'); m.name = 'viewport'; document.head.appendChild(m); }
    if (!m.content) m.content = 'width=device-width, initial-scale=1'; if (!m.content.includes('viewport-fit')) m.content += ', viewport-fit=cover';
  }, []);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setIdx((i) => { if (i >= steps.length - 1) { setPlaying(false); return i; } return i + 1; }), 1000 / speed);
    return () => clearInterval(t);
  }, [playing, speed, steps.length]);

  const swap = useCallback(() => setLayout((l) => ({ ...l, swapped: !l.swapped })), []);
  const step = useCallback(() => setIdx((i) => Math.min(i + 1, steps.length - 1)), [steps.length]);
  const back = () => { setPlaying(false); setIdx((i) => Math.max(i - 1, -1)); };
  const reset = useCallback(() => { setIdx(-1); setPlaying(false); }, []);
  const play = useCallback(() => { if (idx >= steps.length - 1) setIdx(-1); setPlaying(true); }, [idx, steps.length]);
  const seek = (i: number) => { setPlaying(false); setIdx(Math.max(-1, Math.min(i, steps.length - 1))); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); swap(); }
      else if (e.key === 'F5') { e.preventDefault(); if (e.shiftKey) reset(); else if (playing) setPlaying(false); else play(); }
      else if (e.key === 'F10') { e.preventDefault(); step(); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [swap, play, step, reset, playing]);

  const sample = () => { setLoad((s) => ({ n: s.n + 1 })); setTab('blocks'); };
  const blank = () => { setLoad((s) => ({ n: s.n + 1, prog: [] })); setTab('blocks'); };
  const select = (id: PanelId) => setView((v) => (v === id ? null : id));
  const sheet = (id: PanelId) => { setView((v) => (v === id ? null : id)); };

  /** Installs packs from JSON text, switches to the newest one and reports problems; returns true when something was installed. */
  const installText = async (text: string, source: string, quiet = false) => {
    const r = await install(text, source);
    if (r.installed.length) { setLangId(r.installed[r.installed.length - 1].id); if (!quiet) setToast(`Loaded ${r.installed.map((p) => p.name).join(', ')}`); }
    if (r.errors.length || (r.warnings.length && !quiet)) setReport({ title: r.errors.length ? `Problems in ${source}` : `Notes for ${source}`, errors: r.errors, warnings: r.warnings });
    return r;
  };
  const applyJson = async (text: string) => {
    const r = await install(text, 'Language JSON');
    if (!r.installed.length) { setEditorErr(r.errors); return; }
    setLangId(r.installed[r.installed.length - 1].id); setEditor(null); setEditorErr([]); setToast(`Applied ${r.installed[r.installed.length - 1].name}`);
    if (r.warnings.length) setReport({ title: 'Notes for Language JSON', errors: [], warnings: r.warnings });
  };
  const loadPack = async () => { for (const f of await openTextFiles('.json', true)) await installText(f.text, f.name); };
  const dropFiles = async (files: FileList) => { for (const f of [...files].filter((x) => /\.json$/i.test(x.name))) await installText(await f.text(), f.name); };
  const exportPack = async () => { const path = await saveText(`${lang.id}.json`, JSON.stringify(lang, null, 2)); setToast(path ? `Saved ${path}` : `Exported ${lang.id}.json`); };
  const removePack = async () => { const was = lang.name; await remove(lang.id); setToast(isBuiltin(lang.id) ? `${was} restored to the built-in version` : `Removed ${was}`); if (!isBuiltin(lang.id)) setLangId('python'); };

  const menus: Menu[] = [
    { label: 'File', items: [
      { label: 'New workspace', icon: 'file', onClick: blank }, { label: 'Open sample program', icon: 'sparkle', onClick: sample }, { label: 'Load language pack…', icon: 'upload', onClick: loadPack },
      { label: 'Export language pack (JSON)', icon: 'download', onClick: exportPack },
      { label: 'Export code', icon: 'download', onClick: () => saveText(`program.${lang.fileExtension}`, lines.map((l) => l.text).join('\n')) },
      { label: 'Export project (JSON)', icon: 'download', onClick: () => saveText('project.json', JSON.stringify({ language: lang.id, program }, null, 2)) } ] },
    { label: 'View', items: [
      { label: 'Swap blocks & code', icon: 'swap', kbd: 'Ctrl+\\', onClick: swap }, { label: 'Reset layout', icon: 'reset', onClick: () => setLayout(DEFAULT_LAYOUT) },
      { label: 'Side panel', icon: 'panel', checked: view !== null, onClick: () => setView((v) => (v ? null : 'exec')) } ] },
    { label: 'Run', items: [{ label: 'Run', icon: 'play', kbd: 'F5', onClick: play }, { label: 'Step', icon: 'step', kbd: 'F10', onClick: step }, { label: 'Step back', icon: 'stepBack', onClick: back },
      { label: 'Pause', icon: 'pause', onClick: () => setPlaying(false) }, { label: 'Reset', icon: 'reset', kbd: 'Shift+F5', onClick: reset }] },
  ];

  const side: Record<PanelId, React.ReactNode> = {
    exec: <ExecutionVisualizer steps={steps} idx={idx} speed={speed} onSpeed={setSpeed} onSeek={seek} />,
    mem: <MemoryVisualizer mem={cur?.memory} prev={steps[idx - 1]?.memory} />,
    console: <pre className="console">{(cur?.output ?? []).join('\n') || 'Output appears here when your program prints.'}</pre>,
    learn: <LearnPanel items={ex.items} concepts={ex.concepts} active={cur?.blockId} label={cur?.label} onFocus={setFocus} />,
    quality: <QualityPanel q={q} onFocus={setFocus} />,
    bigo: <ComplexityPanel c={cx} steps={steps.length} />,
    lang: <div className="list">
      {langs.map((l) => <button key={l.id} className={`item ${l.id === lang.id ? 'on' : ''}`} onClick={() => setLangId(l.id)}>{l.name}<small>.{l.fileExtension}</small>{isUser(l.id) && <em className="tag">{isBuiltin(l.id) ? 'edited' : 'pack'}</em>}</button>)}
      <div className="packinfo">
        <b>{lang.name} <small>v{lang.version}</small></b>
        {lang.description && <p>{lang.description}</p>}
        <p>{lang.customBlocks?.length ? `${lang.customBlocks.length} custom block${lang.customBlocks.length > 1 ? 's' : ''}: ${lang.customBlocks.map((b) => b.id).join(', ')}` : 'No custom blocks.'}</p>
        {isUser(lang.id) && <button className="item link" onClick={removePack}><Icon d={ICONS.reset} size={16} />{isBuiltin(lang.id) ? 'Restore built-in version' : 'Remove this pack'}</button>}
      </div>
      <button className="item link" onClick={() => { setEditorErr([]); setEditor(JSON.stringify(lang, null, 2)); }}><Icon d={ICONS.code} size={16} />Edit language JSON…</button>
      <button className="item link" onClick={loadPack}><Icon d={ICONS.upload} size={16} />Load language pack…</button>
      <button className="item link" onClick={exportPack}><Icon d={ICONS.download} size={16} />Export this pack…</button>
      <p className="hint">Drop .json packs anywhere on the window.{folder ? ` Desktop packs are stored in ${folder}.` : ''}</p>
      {problems.map((x) => <p key={x} className="err small">{x}</p>)}</div>,
    theme: <div className="list">{THEMES.map((t) => (
      <button key={t.id} className={`item ${t.id === theme.id ? 'on' : ''}`} onClick={() => setThemeId(t.id)}>
        <i className="sw" style={{ background: `linear-gradient(135deg, ${t.swatch[0]} 50%, ${t.swatch[1]} 50%)` }} />{t.name}</button>))}</div>,
  };

  const atEnd = idx >= steps.length - 1;
  const nav: { id: string; icon: keyof typeof ICONS; label: string; on: boolean; go: () => void }[] = [
    { id: 'blocks', icon: 'blocks', label: 'Blocks', on: tab === 'blocks', go: () => setTab('blocks') },
    { id: 'code', icon: 'code', label: 'Code', on: tab === 'code', go: () => setTab('code') },
    { id: 'exec', icon: 'exec', label: 'Debug', on: view === 'exec', go: () => sheet('exec') },
    { id: 'console', icon: 'console', label: 'Output', on: view === 'console', go: () => sheet('console') },
    { id: 'more', icon: 'more', label: 'More', on: view !== null && view !== 'exec' && view !== 'console', go: () => setView((v) => (v && v !== 'exec' && v !== 'console' ? null : 'mem')) },
  ];

  return (
    <div className="app" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void dropFiles(e.dataTransfer.files); } }}>
      <div className="titlebar">
        <MenuBar menus={menus} compact={mobile} /><span className="spacer" />
        {mobile && <span className="stepcount">{steps.length ? `${Math.max(idx + 1, 0)}/${steps.length}` : ''}</span>}
        <div className="runbar">
          <button title="Step back" aria-label="Step back" onClick={back} disabled={idx < 0}><Icon d={ICONS.stepBack} size={16} /></button>
          {playing ? <button title="Pause (F5)" aria-label="Pause" onClick={() => setPlaying(false)}><Icon d={ICONS.pause} size={16} /></button>
            : <button className="go" title="Run (F5)" aria-label="Run" onClick={play} disabled={!steps.length}><Icon d={ICONS.play} size={16} /></button>}
          <button title="Step (F10)" aria-label="Step" onClick={step} disabled={atEnd}><Icon d={ICONS.step} size={16} /></button>
          <button title="Reset (Shift+F5)" aria-label="Reset" onClick={reset} disabled={idx < 0 && !playing}><Icon d={ICONS.reset} size={16} /></button>
        </div>
      </div>
      <div className="shell">
        {!mobile && <ActivityBar order={layout.dock} active={view} titles={TITLES} onSelect={select} onReorder={(dock) => setLayout((l) => ({ ...l, dock }))} />}
        {!mobile && view && <div className="sidebar"><div className="sidehead"><Icon d={ICONS[view]} size={14} />{TITLES[view]}<span className="spacer" />
          <button aria-label="Close panel" title="Close panel" onClick={() => setView(null)}><Icon d={ICONS.close} size={14} /></button></div><div className="sidebody">{side[view]}</div></div>}
        <div className="editor">
          <SplitView swapped={layout.swapped} split={layout.split} onSplit={(split) => setLayout((l) => ({ ...l, split }))} single={mobile ? tab : null}
            blocks={<div className="col"><div className="tabstrip"><span className="tab"><Icon d={ICONS.blocks} size={14} />Blocks</span><span className="spacer" />
              <button className="ibtn hide-sm" title="Load the sample program" onClick={sample}><Icon d={ICONS.sparkle} size={16} /><span>Sample</span></button></div>
              <div className="fill">{ready ? <BlocklyPane lang={lang} packs={langs} dark={theme.dark} activeId={cur?.blockId ?? focus} load={load} onProgram={setProgram} /> : <p className="hint">Loading languages…</p>}</div></div>}
            code={<CodeView lines={lines} activeLine={activeLine} warnings={warnings} lang={lang} onApply={(prog) => { setLoad((s) => ({ n: s.n + 1, prog })); if (mobile) setTab('blocks'); }} />} />
        </div>
        {mobile && view && <div className="msheet-panel">
          <div className="grab" />
          <div className="chips-row" role="tablist">{layout.dock.map((id) => <button key={id} role="tab" aria-selected={id === view} className={id === view ? 'on' : ''} onClick={() => setView(id)}><Icon d={ICONS[id]} size={15} />{TITLES[id]}</button>)}</div>
          <div className="sidebody">{side[view]}</div></div>}
      </div>
      {mobile
        ? <nav className="bottomnav" aria-label="Main">{nav.map((n) => <button key={n.id} className={n.on ? 'on' : ''} aria-pressed={n.on} onClick={n.go}><Icon d={ICONS[n.icon]} size={20} /><span>{n.label}</span></button>)}</nav>
        : <footer className="statusbar">
          <span>{steps.length ? `Step ${Math.max(idx + 1, 0)}/${steps.length}` : 'No program'}</span><span className="spacer" />
          <button onClick={() => setView('bigo')}><Icon d={ICONS.bigo} size={13} />{cx.time}</button>
          <button onClick={() => setView('quality')}><Icon d={ICONS.quality} size={13} />Quality {q.score}</button>
          <button onClick={swap}><Icon d={ICONS.swap} size={13} />Swap panes</button>
          <button onClick={() => setView('theme')}><Icon d={ICONS.theme} size={13} />{theme.name}</button>
          <button onClick={() => setView('lang')}><Icon d={ICONS.lang} size={13} />{lang.name}</button>
        </footer>}
      {editor !== null && (
        <div className="modal" onClick={() => setEditor(null)}><div className="sheet" onClick={(e) => e.stopPropagation()}>
          <h3>Language JSON</h3>
          <textarea value={editor} onChange={(e) => setEditor(e.target.value)} spellCheck={false} />
          {editorErr.length > 0 && <ul className="errlist">{editorErr.map((x) => <li key={x}>{x}</li>)}</ul>}
          <div className="row"><button onClick={() => setEditor(null)}>Cancel</button><button className="primary" onClick={() => void applyJson(editor)}>Apply and hot-swap</button></div>
        </div></div>
      )}
      {report && (
        <div className="modal" onClick={() => setReport(null)}><div className="sheet small" onClick={(e) => e.stopPropagation()}>
          <h3>{report.title}</h3>
          {report.errors.length > 0 && <ul className="errlist">{report.errors.map((x) => <li key={x}>{x}</li>)}</ul>}
          {report.warnings.length > 0 && <ul className="warnlist">{report.warnings.map((x) => <li key={x}>{x}</li>)}</ul>}
          <div className="row"><button className="primary" onClick={() => setReport(null)}>OK</button></div>
        </div></div>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
