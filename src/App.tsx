import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { openTextFiles, openFolder, packStore, saveText, workspace } from './services/tauriBridge';
import { ChallengePanel } from './components/learn/ChallengePanel';
import { DebugExtras } from './components/debug/DebugExtras';
import { breakpoints, registerBreakpointMenu } from './components/debug/breakpoints';
import { importProject, readable, type ForeignFile } from './languages/importProject';
import { FileExplorer } from './components/files/FileExplorer';
import { ProjectPanel } from './components/project/ProjectPanel';
import { UdfPanel } from './components/udf/UdfPanel';
import { useUdfs } from './hooks/useUdfs';
import { parseCode } from './languages/parser';
import { SAMPLES, sampleProgram } from './languages/samplePrograms';
import { walkStmts, walkExpr, exprsOf } from './types/ast';
import { buildProject, type ImportMode, type SourceFile } from './languages/project';
import { RunnerPanel } from './components/runner/RunnerPanel';
import { THEMES } from './themes';
import { analyzeComplexity } from './analysis/complexity';
import { explain } from './analysis/explain';
import { lint } from './analysis/lint';
import { ComplexityPanel, LearnPanel, QualityPanel } from './components/analysis/Panels';
import type { PanelId, Stmt, WorkspaceLayout } from './types';

const DEFAULT_LAYOUT: WorkspaceLayout = { swapped: false, split: 0.58, dock: ['files', 'exec', 'native', 'tasks', 'udf', 'projects', 'mem', 'console', 'learn', 'quality', 'bigo', 'lang', 'theme'] };
const TITLES: Record<PanelId, string> = { exec: 'Run & Debug', native: 'Native Run', tasks: 'Challenges', udf: 'My Functions', projects: 'Projects', files: 'Explorer', mem: 'Memory', console: 'Console', learn: 'Learn', quality: 'Code Quality', bigo: 'Big-O', lang: 'Language', theme: 'Theme' };
const stored = () => { try { return localStorage.getItem('theme') ?? 'dark-plus'; } catch { return 'dark-plus'; } };
const storedLang = () => { try { return localStorage.getItem('graft-lang') ?? 'python'; } catch { return 'python'; } };
registerBreakpointMenu();
const storedFiles = (): { files: SourceFile[]; active: number } => {
  try { const s = JSON.parse(localStorage.getItem('graft-files') ?? ''); if (s.files[s.active]) return s; } catch { /* first run */ }
  return { files: [{ name: 'main', program: [] }], active: 0 };
};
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
  const [files, setFiles] = useState(() => storedFiles().files);
  const [active, setActive] = useState(() => storedFiles().active);
  const saved = useMemo(() => files.map((f, i) => (i === active ? { ...f, program } : f)), [files, active, program]);
  useEffect(() => { try { localStorage.setItem('graft-files', JSON.stringify({ files: saved, active })); } catch { /* storage unavailable */ } }, [saved, active]);
  /* Functions defined in the other files can be called from this one. */
  const shared = useMemo(() => {
    const own = new Set(program.flatMap((s) => (s.kind === 'function' ? [s.name] : [])));
    return files.flatMap((f, i) => (i === active ? [] : f.program.filter((s) => s.kind === 'function' && !own.has(s.name))));
  }, [files, active, program]);
  const full = useMemo(() => [...shared, ...program], [shared, program]);
  const udfs = useUdfs();
  const [projectName, setProjectName] = useState(() => localStorage.getItem('graft-project-name') ?? 'my-project');
  const nameProject = (n: string) => { setProjectName(n); try { localStorage.setItem('graft-project-name', n); } catch { /* storage unavailable */ } };
  const [root, setRoot] = useState(() => localStorage.getItem('graft-root') ?? '');
  const changeRoot = (r: string) => { setRoot(r); try { localStorage.setItem('graft-root', r); } catch { /* storage unavailable */ } };
  const [mode, setMode] = useState<ImportMode>('import');
  const [shown, setShown] = useState(0);
  const { outputs, warnings } = useMemo(() => buildProject(saved, active, lang, mode, projectName), [saved, active, lang, mode, projectName]);
  const lines = outputs[0].lines;
  const output = outputs[shown] ?? outputs[0];
  const [simInput, setSimInput] = useState('');
  const execution = useMemo(() => {
    try { return { steps: runProgram(full, 400, simLookup, simInput.split(/\s+/).filter(Boolean), saved.some((f) => f.libs?.trim()) || /\.(code|wrap)"/.test(JSON.stringify(full))), error: '' }; }
    catch (error) {
      // A malformed or unsupported program must not crash the React render tree.
      return { steps: [] as ReturnType<typeof runProgram>, error: error instanceof Error ? error.message : 'Program execution failed' };
    }
  }, [full, langs, simInput, saved]);
  const steps = execution.steps;
  useEffect(() => { if (execution.error) setToast(`Execution error: ${execution.error}`); }, [execution.error]);
  const cur = steps[idx];
  const cx = useMemo(() => analyzeComplexity(full), [full]);
  const q = useMemo(() => lint(full), [full, langs]);
  const ex = useMemo(() => explain(full), [full, langs]);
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
    const t = setInterval(() => setIdx((i) => { if (i >= steps.length - 1) { setPlaying(false); return i; } if (breakpoints.has(steps[i + 1].blockId)) setPlaying(false); return i + 1; }), 1000 / speed);
    return () => clearInterval(t);
  }, [playing, speed, steps]);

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

  const [recent, setRecent] = useState<{ at: string; language: string; program: Stmt[] }[]>(() => { try { return JSON.parse(localStorage.getItem('graft-recent') ?? '[]'); } catch { return []; } });
  /** Keeps the program that is about to be replaced. */
  const remember = () => {
    if (!program.length) return;
    const next = [{ at: new Date().toLocaleString(), language: lang.id, program }, ...recent].slice(0, 5);
    setRecent(next); try { localStorage.setItem('graft-recent', JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const reopen = (r: (typeof recent)[number]) => { remember(); if (langs.some((l) => l.id === r.language)) setLangId(r.language); setLoad((s) => ({ n: s.n + 1, prog: r.program })); setTab('blocks'); };
  const show = (list: SourceFile[], i: number) => { setFiles(list); setActive(i); setLoad((s) => ({ n: s.n + 1, prog: list[i].program })); setTab('blocks'); };
  const addFile = () => { let n = saved.length + 1; while (saved.some((f) => f.name === `file${n}`)) n++; show([...saved, { name: `file${n}`, program: [] }], saved.length); };
  const addNamed = (typed: string, program: Stmt[] = []): string | null => {
    // "helpers.rs" also switches the project to the language that writes .rs files
    const [name, extension, ...rest] = typed.split('.');
    const target = extension ? langs.find((l) => l.fileExtension === extension) : undefined;
    if (rest.length || (extension !== undefined && !target)) return 'No language pack writes that file type';
    if (!/^[A-Za-z_]\w*$/.test(name)) return 'Use letters, digits and _, starting with a letter';
    if (saved.some((f) => f.name.toLowerCase() === name.toLowerCase())) return 'A file with that name already exists';
    if (target) setLangId(target.id);
    show([...saved, { name, program }], saved.length); return null;
  };
  /** Opens the file that holds a function and highlights its block. */
  const goToFunction = (i: number, name: string) => {
    if (i !== active) show(saved, i); else setTab('blocks');
    const fn = saved[i].program.find((s) => s.kind === 'function' && s.name === name);
    if (fn) window.setTimeout(() => { reset(); setFocus(fn.id); }, 100);
  };
  /** A module is a file that starts with a function other files can call. */
  const addModule = (name: string) => addNamed(name, [{ id: `m${Date.now()}`, kind: 'function', name: `${name}_function`, params: [], body: [] }]);
  const libsOf = () => (saved[active].libs ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const setLibs = (list: string[]) => setFiles((l) => l.map((f, i) => (i === active ? { ...f, libs: list.join(', ') } : f)));
  const addLibrary = (name: string): string | null => {
    if (!/^[A-Za-z_][\w./-]*$/.test(name)) return 'Enter a library name such as math';
    if (!libsOf().includes(name)) setLibs([...libsOf(), name]);
    return null;
  };
  /** Brings existing source files into this project, in its language. */
  const addExisting = async () => {
    const picked = (await openTextFiles('', true)).filter((f) => readable(f.name, f.text.length));
    const got = picked.length ? importProject(picked.map((f) => ({ path: f.name, text: f.text })), langs, lang) : null;
    if (!got) return;
    const merged = [...saved];
    for (const f of got.files) {
      let name = f.name;
      for (let n = 2; merged.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = `${f.name}_${n}`;
      merged.push({ ...f, name });
    }
    setOther((o) => [...o, ...got.other.filter((x) => !o.some((y) => y.path === x.path))]); setViewing(null);
    if (got.files.length) show(merged, saved.length);
    setToast(`Added ${got.files.length} of ${picked.length} files${got.other.length ? '; the rest are read-only in the Explorer' : ''}`);
  };
  const closeFile = () => { remember(); show(saved.filter((_, i) => i !== active), Math.max(active - 1, 0)); };
  const rename = (name: string) => setFiles((l) => l.map((f, i) => (i === active ? { ...f, name } : f)));
  /** A function written in the panel becomes an ordinary function stack on the canvas. */
  const useFunction = (u: { name: string; params: string[]; body: string }): string | null => {
    const python = langs.find((l) => l.id === 'python')!;
    const r = parseCode(`def ${u.name}(${u.params.join(', ')}):\n    return ${u.body.trim().replace(/;$/, '')}`, python);
    const fn = r.prog?.[0];
    if (!fn || fn.kind !== 'function') return `Cannot turn this into blocks: ${r.error?.msg ?? 'unsupported expression'}`;
    const known = new Set([u.name, ...full.flatMap((s) => (s.kind === 'function' ? [s.name] : []))]);
    let unknown = '';
    walkStmts(fn.body, (s) => exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'call' && !known.has(x.name)) unknown = x.name; })));
    if (unknown) return `"${unknown}()" has no block version; define it as a function first`;
    setLoad((s) => ({ n: s.n + 1, prog: [...program.filter((s) => !(s.kind === 'function' && s.name === u.name)), fn] }));
    return null;
  };
  const sample = (index = 0) => { remember(); setLoad((s) => ({ n: s.n + 1, prog: sampleProgram(index) })); setTab('blocks'); };
  const blank = () => { remember(); setLoad((s) => ({ n: s.n + 1, prog: [] })); setTab('blocks'); };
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
  const [other, setOther] = useState<ForeignFile[]>(() => { try { return JSON.parse(localStorage.getItem('graft-other') ?? '[]'); } catch { return []; } });
  useEffect(() => { try { localStorage.setItem('graft-other', JSON.stringify(other)); } catch { /* too large or unavailable */ } }, [other]);
  /* Block ids change on reload, so they are left out when looking for changes. */
  const snapshot = JSON.stringify({ name: projectName, language: lang.id, mode, files: saved, other }, (k, v) => (k === 'id' ? undefined : v));
  const snapshotRef = useRef(snapshot); snapshotRef.current = snapshot;
  const [clean, setClean] = useState(() => localStorage.getItem('graft-clean') ?? '');
  const markClean = (s: string) => { setClean(s); try { localStorage.setItem('graft-clean', s); } catch { /* storage unavailable */ } };
  const markCleanSoon = () => window.setTimeout(() => markClean(snapshotRef.current), 500); // after the blocks have loaded
  const newProject = () => { remember(); setOther([]); setViewing(null); nameProject('my-project'); show([{ name: 'main', program: [] }], 0); markCleanSoon(); };
  const saveFolder = async () => {
    const json = JSON.stringify({ name: projectName, language: lang.id, mode, files: saved, active, other }, null, 2);
    const now = snapshot;
    try {
      const path = await workspace.save(root, projectName, [['project.json', json], ...outputs.map((o): [string, string] => [o.name, o.lines.map((l) => l.text).join('\n')]), ...other.map((f): [string, string] => [`other/${f.path}`, f.text])]);
      markClean(now); setToast(`Saved ${path}`);
    } catch (e) { setToast(String(e)); }
  };
  const [viewing, setViewing] = useState<number | null>(null);
  /** Loads source files from any project. The originals are only read. */
  const loadSources = (picked: { path: string; text: string }[]) => {
    if (!picked.length) return;
    const got = importProject(picked, langs);
    if (!got) return;
    remember(); setOther(got.other); setViewing(null);
    const folder = picked[0].path.includes('/') ? picked[0].path.split('/')[0] : got.files[0]?.name ?? 'imported';
    nameProject(`${folder.replace(/[^A-Za-z0-9_-]/g, '-')}-graft`);
    if (got.files.length) { setLangId(got.language); show(got.files, got.active); }
    setView('files');
    setToast(`Converted ${got.files.length} of ${picked.length} files to blocks${got.other.length ? '; the rest are read-only in the Explorer' : ''}`);
  };
  const openAnyFolder = async () => loadSources(await openFolder(readable));
  const openProject = async () => {
    const picked = await openTextFiles(['.json', ...langs.map((l) => `.${l.fileExtension}`)].join(','), true);
    if (picked.length === 1 && picked[0].name.endsWith('.json')) loadProject(picked[0].text, picked[0].name);
    else loadSources(picked.map((f) => ({ path: f.name, text: f.text })));
  };
  const loadProject = (text: string, source: string) => {
    try {
      const data = JSON.parse(text) as { language?: string; program?: Stmt[]; files?: SourceFile[]; active?: number; name?: string; mode?: ImportMode; other?: ForeignFile[] };
      setOther(Array.isArray(data.other) ? data.other : []); setViewing(null);
      if (data.mode === 'import' || data.mode === 'copy') setMode(data.mode);
      if (typeof data.name === 'string') nameProject(data.name);
      if (data.files?.every((x) => typeof x.name === 'string' && Array.isArray(x.program)) && data.files.length) {
        remember(); if (langs.some((l) => l.id === data.language)) setLangId(data.language!);
        show(data.files, data.files[data.active ?? 0] ? data.active ?? 0 : 0); markCleanSoon(); return;
      }
      if (!Array.isArray(data.program)) throw new Error('no program in this file');
      if (data.language && langs.some((l) => l.id === data.language)) setLangId(data.language);
      remember(); setLoad((s) => ({ n: s.n + 1, prog: data.program })); setTab('blocks');
    } catch (e) { setToast(`Could not open ${source}: ${e instanceof Error ? e.message : 'invalid file'}`); }
  };
  const saveRef = useRef(saveFolder); saveRef.current = saveFolder;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveRef.current(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const exportPack = async () => { const path = await saveText(`${lang.id}.json`, JSON.stringify(lang, null, 2)); setToast(path ? `Saved ${path}` : `Exported ${lang.id}.json`); };
  const removePack = async () => { const was = lang.name; await remove(lang.id); setToast(isBuiltin(lang.id) ? `${was} restored to the built-in version` : `Removed ${was}`); if (!isBuiltin(lang.id)) setLangId('python'); };

  const menus: Menu[] = [
    { label: 'File', items: [
      { label: 'New workspace', icon: 'file', onClick: blank }, ...SAMPLES.map((x, i) => ({ label: `Sample: ${x.title}`, icon: 'sparkle' as const, onClick: () => sample(i) })), { label: 'Open folder…', icon: 'upload', onClick: openAnyFolder }, { label: 'Open project or files…', icon: 'upload', onClick: openProject }, ...recent.map((r) => ({ label: `Recent: ${r.at}`, icon: 'file' as const, onClick: () => reopen(r) })), { label: 'Load language pack…', icon: 'upload', onClick: loadPack },
      { label: 'Export language pack (JSON)', icon: 'download', onClick: exportPack },
      { label: 'Save project folder', icon: 'download', onClick: saveFolder }, { label: 'Export code', icon: 'download', onClick: async () => { for (const o of outputs) await saveText(o.name, o.lines.map((l) => l.text).join('\n')); } },
      { label: 'Export project (JSON)', icon: 'download', onClick: () => saveText('project.json', JSON.stringify({ language: lang.id, files: saved, active }, null, 2)) } ] },
    { label: 'View', items: [
      { label: 'Swap blocks & code', icon: 'swap', kbd: 'Ctrl+\\', onClick: swap }, { label: 'Reset layout', icon: 'reset', onClick: () => setLayout(DEFAULT_LAYOUT) },
      { label: 'Side panel', icon: 'panel', checked: view !== null, onClick: () => setView((v) => (v ? null : 'exec')) } ] },
    { label: 'Run', items: [{ label: 'Run', icon: 'play', kbd: 'F5', onClick: play }, { label: 'Step', icon: 'step', kbd: 'F10', onClick: step }, { label: 'Step back', icon: 'stepBack', onClick: back },
      { label: 'Pause', icon: 'pause', onClick: () => setPlaying(false) }, { label: 'Reset', icon: 'reset', kbd: 'Shift+F5', onClick: reset }] },
  ];

  const side: Record<PanelId, React.ReactNode> = {
    exec: <><ExecutionVisualizer steps={steps} idx={idx} speed={speed} onSpeed={setSpeed} onSeek={seek} />
      <DebugExtras mem={cur?.memory} input={simInput} onInput={setSimInput} /> </>,
    native: <RunnerPanel extra={outputs.slice(1).map((o) => ({ name: o.name, content: o.lines.map((l) => l.text).join('\n') }))} stdin={simInput} onStdin={setSimInput} key={lang.id} langId={lang.id} entry={outputs[0].name} lines={lines} expected={(steps[steps.length - 1]?.output ?? []).join('\n')} onError={(id) => { reset(); setFocus(id); }} />,
    projects: <ProjectPanel dirty={snapshot !== clean} onNew={newProject} root={root} onRoot={changeRoot} name={projectName} onName={nameProject} onSave={saveFolder} onOpen={(json) => loadProject(json, projectName)} />,
    files: <FileExplorer project={projectName} files={saved} active={active} outputs={outputs} shown={shown} onOpen={(i) => { if (i !== active) show(saved, i); else setTab('blocks'); }}
      onAdd={addNamed} onDelete={closeFile} onFunction={goToFunction} onOutput={(i) => { setViewing(null); setShown(i); setTab('code'); }} other={other} onOther={(i) => { setViewing(i); setTab('code'); }} onOpenFolder={openAnyFolder}
      onAddModule={addModule} onAddFiles={addExisting} onAddLibrary={addLibrary} onRemoveLibrary={(n) => setLibs(libsOf().filter((x) => x !== n))} />,
    udf: <UdfPanel api={udfs} onUse={useFunction} />,
    tasks: <ChallengePanel looped={JSON.stringify(program).match(/"kind":"(for|while|repeat)"/) !== null} output={(steps[steps.length - 1]?.output ?? []).join('\n')} />,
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
            blocks={<div className="col"><div className="tabstrip codebar">{saved.map((f, i) => (i === active
              ? <span key={i} className="tab"><input aria-label="File name" value={f.name} size={Math.max(f.name.length, 4)} onChange={(e) => rename(e.target.value)} style={{ background: 'transparent', border: 0, color: 'inherit', font: 'inherit' }} />{saved.length > 1 && <button className="ibtn" title="Delete file (kept in Recent)" onClick={closeFile}>×</button>}</span>
              : <button key={i} className="ibtn" onClick={() => show(saved, i)}>{f.name}</button>))}<button className="ibtn" title="New file" onClick={addFile}>+</button><span className="spacer" />{snapshot !== clean && <span title="Unsaved changes">●</span>}<input aria-label="Project name" title="Project name" value={projectName} size={14} data-dirty={snapshot !== clean} onChange={(e) => nameProject(e.target.value)} /><span className="spacer" />
              <button className="ibtn hide-sm" title="Load the sample program" onClick={() => sample()}><Icon d={ICONS.sparkle} size={16} /><span>Sample</span></button></div>
              <div className="fill">{ready ? <BlocklyPane lang={lang} packs={langs} dark={theme.dark} activeId={cur?.blockId ?? focus} load={load} onProgram={setProgram} /> : <p className="hint">Loading languages…</p>}</div></div>}
            code={<div className="col"><div className="tabstrip">
              {outputs.map((o, i) => <button key={o.name} className={`ibtn ${o === output ? 'on' : ''}`} onClick={() => { setViewing(null); setShown(i); }}>{o.name}</button>)}<span className="spacer" />
              <select title="How other files' functions are used" value={mode} onChange={(e) => { setMode(e.target.value as ImportMode); setShown(0); }}><option value="import">Import functions</option><option value="copy">Copy definitions</option></select>
              <input aria-label="Libraries" placeholder="Libraries, e.g. math" value={files[active].libs ?? ''} onChange={(e) => setFiles((l) => l.map((f, i) => (i === active ? { ...f, libs: e.target.value } : f)))} /></div>
              <div className="fill">{viewing !== null && other[viewing] ? <div className="col"><p className="hint">{other[viewing].path}: {other[viewing].reason} <button className="btn" onClick={() => setViewing(null)}>Close</button></p><pre className="console fill">{other[viewing].text}</pre></div> : output === outputs[0] ? <CodeView lines={lines} activeLine={activeLine} warnings={warnings} lang={lang} onApply={(prog) => { setLoad((s) => ({ n: s.n + 1, prog: prog.filter((p) => !(p.kind === 'function' && shared.some((x) => x.kind === 'function' && x.name === p.name))) })); if (mobile) setTab('blocks'); }} /> : <pre className="console">{output.lines.map((l) => l.text).join('\n')}</pre>}</div></div>} />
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
