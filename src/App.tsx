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
import { generate } from './languages/generator';
import { LANGUAGES } from './languages/samples';
import { openText, saveText } from './services/tauriBridge';
import { THEMES } from './themes';
import { analyzeComplexity } from './analysis/complexity';
import { explain } from './analysis/explain';
import { lint } from './analysis/lint';
import { ComplexityPanel, LearnPanel, QualityPanel } from './components/analysis/Panels';
import type { LanguageConfigJSON, PanelId, Stmt, WorkspaceLayout } from './types';

const DEFAULT_LAYOUT: WorkspaceLayout = { swapped: false, split: 0.58, dock: ['exec', 'mem', 'console', 'learn', 'quality', 'bigo', 'lang', 'theme'] };
const TITLES: Record<PanelId, string> = { exec: 'Run & Debug', mem: 'Memory', console: 'Console', learn: 'Learn', quality: 'Code Quality', bigo: 'Big-O', lang: 'Language', theme: 'Theme' };
const stored = () => { try { return localStorage.getItem('theme') ?? 'dark-plus'; } catch { return 'dark-plus'; } };
const MQ = '(max-width: 720px)';
const isMobile = () => typeof window !== 'undefined' && window.matchMedia(MQ).matches;

function useMobile() {
  const [m, setM] = useState(isMobile);
  useEffect(() => { const q = window.matchMedia(MQ); const f = () => setM(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return m;
}

export default function App() {
  const mobile = useMobile();
  const [langs, setLangs] = useState<LanguageConfigJSON[]>(LANGUAGES);
  const [langId, setLangId] = useState(LANGUAGES[0].id);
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
  const [editorErr, setEditorErr] = useState('');
  const [focus, setFocus] = useState<string>();

  const theme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];
  const lang = langs.find((l) => l.id === langId) ?? langs[0];
  const { lines, warnings } = useMemo(() => generate(program, lang), [program, lang]);
  const steps = useMemo(() => runProgram(program), [program]);
  const cur = steps[idx];
  const cx = useMemo(() => analyzeComplexity(program), [program]);
  const q = useMemo(() => lint(program), [program]);
  const ex = useMemo(() => explain(program), [program]);
  const activeLine = cur ? lines.findIndex((l) => l.blockId === cur.blockId) : -1;

  useEffect(() => { setIdx(-1); setPlaying(false); }, [program]);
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

  const applyJson = (text: string) => {
    try {
      const c = JSON.parse(text) as LanguageConfigJSON;
      if (!c.id || !c.name || !c.templates || typeof c.indent !== 'string' || typeof c.binary !== 'string') throw new Error('Missing required fields: id, name, indent, binary, templates.');
      setLangs((all) => [...all.filter((l) => l.id !== c.id), c]); setLangId(c.id); setEditor(null); setEditorErr('');
    } catch (e) { setEditorErr(e instanceof Error ? e.message : 'Invalid JSON'); }
  };
  const loadPack = async () => { const t = await openText(); if (t) applyJson(t); };

  const menus: Menu[] = [
    { label: 'File', items: [
      { label: 'New workspace', icon: 'file', onClick: blank }, { label: 'Open sample program', icon: 'sparkle', onClick: sample }, { label: 'Load language pack…', icon: 'upload', onClick: loadPack },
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
      {langs.map((l) => <button key={l.id} className={`item ${l.id === lang.id ? 'on' : ''}`} onClick={() => setLangId(l.id)}>{l.name}<small>.{l.fileExtension}</small></button>)}
      <button className="item link" onClick={() => setEditor(JSON.stringify(lang, null, 2))}><Icon d={ICONS.code} size={16} />Edit language JSON…</button>
      <button className="item link" onClick={loadPack}><Icon d={ICONS.upload} size={16} />Load language pack…</button></div>,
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
    <div className="app">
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
              <div className="fill"><BlocklyPane lang={lang} dark={theme.dark} activeId={cur?.blockId ?? focus} load={load} onProgram={setProgram} /></div></div>}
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
          {editorErr && <p className="err">{editorErr}</p>}
          <div className="row"><button onClick={() => setEditor(null)}>Cancel</button><button className="primary" onClick={() => applyJson(editor)}>Apply and hot-swap</button></div>
        </div></div>
      )}
    </div>
  );
}
