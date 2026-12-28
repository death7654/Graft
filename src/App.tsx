import StartHere from './components/learn/StartHere';
import {VectorPlot} from './components/lab/VectorPlot';
import {BlockDesigner} from './components/code/BlockDesigner';
import {SourceRegions} from './components/code/SourceRegions';
import {chooseSource} from './services/tauriBridge';
import {StudioLab,modes,type Mode} from './components/lab/StudioLab';
import { validateFiles, validateProgram } from './services/validateProject';
import { extendPack, apiFiles, libraryApi } from './languages/sdk';
import { WindowControls, hasWindowControls, isMac } from './components/layout/WindowControls';
import { TraceTools } from './components/debug/TraceTools';
import { Navigate } from './components/project/Navigate';
import { PatchPreview } from './components/project/PatchPreview';
import { patchSource } from './languages/patch';
import { ScratchDialog } from './components/project/ScratchDialog';
import { invoke, isTauri } from '@tauri-apps/api/core';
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
import { importBackground } from './languages/background';
import { importProject, languageIndex, readable, type ForeignFile } from './languages/importProject';
import { FileExplorer } from './components/files/FileExplorer';
import { ProjectPanel } from './components/project/ProjectPanel';
import { UdfPanel } from './components/udf/UdfPanel';
import { useUdfs } from './hooks/useUdfs';
import { saveDraft, snapshotOf, sameSnapshot, type Draft } from './services/drafts';
import { sourceTree } from './languages/sourceTree';
import { projectZip, validPath } from './services/archive';
import { library } from './languages/libraries';
import { grammarKind } from './languages/syntax';
import { parseCode } from './languages/parser';
import { SAMPLES, sampleProgram } from './languages/samplePrograms';
import { walkStmts, walkExpr, exprsOf } from './types/ast';
import { buildProject, resolveModules, entryOf, type ImportMode, type SourceFile } from './languages/project';
import { RunnerPanel } from './components/runner/RunnerPanel';
import { Coach } from './components/learn/Coach';
import { THEMES } from './themes';
import { analyzeComplexity } from './analysis/complexity';
import { explain } from './analysis/explain';
import { lint } from './analysis/lint';
import { ComplexityPanel, LearnPanel, QualityPanel } from './components/analysis/Panels';
import type { PanelId, Stmt, WorkspaceLayout } from './types';

const DEFAULT_LAYOUT: WorkspaceLayout = { swapped: false, split: 0.58, dock: ['learn', 'files', 'exec', 'tasks', 'bigo', 'mem', 'console', 'quality', 'native', 'projects', 'udf', 'lang', 'theme'] };
const TITLES: Record<PanelId, string> = { exec: 'Run & Debug', native: 'Native Run', tasks: 'Challenges', udf: 'My Functions', projects: 'Projects', files: 'Explorer', mem: 'Memory', console: 'Console', learn: 'Learn', quality: 'Code Quality', bigo: 'Big-O', lang: 'Language', theme: 'Theme' };
const stored = () => { try { return localStorage.getItem('theme') ?? 'light-plus'; } catch { return 'light-plus'; } };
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

export default function App({ draft }: { draft?: Draft } = {}) {
  const mobile = useMobile();
  const { langs, ready, problems, install, remove, isUser, isBuiltin } = useLanguagePacks();
  useEffect(() => {
    if (!ready || !isTauri()) return;
    // Hidden webviews may suspend animation frames. Signal after React commits.
    const timer = window.setTimeout(() => {
      void invoke('workspace_ready').catch(error => console.error('Could not show Graft', error));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [ready]);
  const [langId, setLangId] = useState(() => draft?.language ?? storedLang());
  const [themeId, setThemeId] = useState(stored);
  const [layout, setLayout] = useState<WorkspaceLayout>(DEFAULT_LAYOUT);
  const [view, setView] = useState<PanelId | null>(null);
  const [outputOpen,setOutputOpen]=useState(true);
  const [display, setDisplay] = useState<'blocks' | 'split' | 'code'>('split');
  const [tab, setTab] = useState<'blocks' | 'code'>('blocks');
  const [initial] = useState(() => draft ?? storedFiles());
  const [program, setProgram] = useState<Stmt[]>(initial.files[initial.active].program);
  const [idx, setIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [load, setLoad] = useState<{ n: number; prog?: Stmt[] }>(draft ? { n: 1, prog: draft.files[draft.active].program } : { n: 0 });
  const [editor, setEditor] = useState<string | null>(null);
  const [editorErr, setEditorErr] = useState<string[]>([]);
  const [report, setReport] = useState<{ title: string; errors: string[]; warnings: string[] } | null>(null);
  const [toast, setToast] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [focus, setFocus] = useState<string>();

  const theme = THEMES.find((t) => t.id === themeId) ?? THEMES[0];
  const suffixes = useMemo(() => languageIndex(langs), [langs]);
  const lang = langs.find((l) => l.id === langId) ?? langs[0];
  useMemo(() => setCustomIndex(langs), [langs]); // analysis and the simulator look custom blocks up here
  const [files, setFiles] = useState(initial.files);
  const [active, setActive] = useState(initial.active);
  const saved = useMemo(() => files.map((f, i) => (i === active ? { ...f, program } : f)), [files, active, program]);
  /* Functions defined in the other files can be called from this one. */
  const graph = useMemo(() => resolveModules(saved, active), [saved, active]);
  const { shared } = graph;
  const full = useMemo(() => [...shared, ...program], [shared, program]);
  const udfs = useUdfs();
  const [projectName, setProjectName] = useState(() => draft?.name ?? localStorage.getItem('graft-project-name') ?? 'my-project');
  const nameProject = (n: string) => { setProjectName(n); try { localStorage.setItem('graft-project-name', n); } catch { /* storage unavailable */ } };
  const [root, setRoot] = useState(() => localStorage.getItem('graft-root') ?? '');
  const changeRoot = (r: string) => { setRoot(r); try { localStorage.setItem('graft-root', r); } catch { /* storage unavailable */ } };
  const [mode, setMode] = useState<ImportMode>(draft?.mode ?? 'import');
  const [shown, setShown] = useState(0);
  const { outputs, warnings } = useMemo(() => buildProject(saved, active, lang, mode, projectName, graph), [saved, active, lang, mode, projectName, graph]);
  const entry = entryOf(saved, active);
  const built = () => entry === active ? outputs : buildProject(saved, entry, lang, mode, projectName).outputs;
  const nativeFiles = useMemo(() => view === 'native' ? built() : outputs, [view, entry, outputs]);
  const extra = useMemo(() => view === 'native' ? nativeFiles.slice(1).map(o => ({
    name: o.name, content: o.lines.map(l => l.text).join('\n'),
  })) : [], [view, nativeFiles]);
  const lines = outputs[0].lines;
  const outputNames = useMemo(() => outputs.map(o => o.name), [outputs]);
  const output = outputs[shown] ?? outputs[0];
  const [other, setOther] = useState<ForeignFile[]>(() => { if (draft) return draft.other; try { return JSON.parse(localStorage.getItem('graft-other') ?? '[]'); } catch { return []; } });
  const [simInput, setSimInput] = useState('');
  const execution = useMemo(() => {
    try {
      let external=saved.some(f=>f.libs?.trim());
      if (!external) walkStmts(full,s=>{ if (s.kind==='custom' && /\.(code|wrap)$/.test(s.block)) external=true; });
      return { steps: runProgram(full, 400, simLookup, simInput.split(/\s+/).filter(Boolean), external,
        new Map(other.map(f=>[f.path,f.text]))), error: '' }; }
    catch (error) {
      // A malformed or unsupported program must not crash the React render tree.
      return { steps: [] as ReturnType<typeof runProgram>, error: error instanceof Error ? error.message : 'Program execution failed' };
    }
  }, [full, langs, simInput, saved, other]);
  const steps = execution.steps;
  useEffect(() => { if (execution.error) setToast(`Execution error: ${execution.error}`); }, [execution.error]);
  const cur = steps[idx];
  const hasLoop = useMemo(() => {
    let found = false;
    walkStmts(full, s => { if (s.kind === 'for' || s.kind === 'while' || s.kind === 'repeat' ||
      (s.kind === 'custom' && s.block.endsWith('.arr_each'))) found = true; });
    return found;
  }, [full]);
  const cx = useMemo(() => analyzeComplexity(full), [full]);
  const q = useMemo(() => lint(full), [full, langs]);
  const ex = useMemo(() => explain(full), [full, langs]);
  const lineByBlock = useMemo(() => {
    const index = new Map<string,number>();
    lines.forEach((l,i) => { if (l.blockId && !index.has(l.blockId)) index.set(l.blockId,i); });
    return index;
  },[lines]);
  const activeLine = cur ? lineByBlock.get(cur.blockId) ?? -1 : -1;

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

  const [lab,setLab]=useState<Mode|null>(null);
  const [navigate,setNavigate]=useState(false);
  const swap = useCallback(() => setLayout((l) => ({ ...l, swapped: !l.swapped })), []);
  const step = useCallback(() => setIdx((i) => Math.min(i + 1, steps.length - 1)), [steps.length]);
  const back = () => { setPlaying(false); setIdx((i) => Math.max(i - 1, -1)); };
  const reset = useCallback(() => { setIdx(-1); setPlaying(false); }, []);
  const play = useCallback(() => { if (idx >= steps.length - 1) setIdx(-1); setPlaying(true); }, [idx, steps.length]);
  const seek = (i: number) => { setPlaying(false); setIdx(Math.max(-1, Math.min(i, steps.length - 1))); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey||e.metaKey) && e.shiftKey && e.key.toLowerCase()==='l') {e.preventDefault();setPlaying(false);setLab('Architecture');return;}
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k') { e.preventDefault(); setNavigate(true); return; }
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
  const show = (list: SourceFile[], i: number) => { setViewing(null); setProgram(list[i].program); setFiles(list); setActive(i); setShown(0); setLoad((s) => ({ n: s.n + 1, prog: list[i].program })); setTab('blocks'); };
  const addFile = () => { let n = saved.length + 1; while (saved.some((f) => f.name === `file${n}`)) n++; show([...saved, { name: `file${n}`, program: [] }], saved.length); };
  const addNamed = (typed: string, program: Stmt[] = []): string | null => {
    // "helpers.rs" also switches the project to the language that writes .rs files
    const [name, extension, ...rest] = typed.split('.');
    const target = extension ? suffixes.get(extension.toLowerCase()) : undefined;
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
  const addModule = (name: string) => addNamed(name, [{ id: `m${Date.now()}`, kind: 'function', name: `${name.split('.')[0]}_function`, params: [], body: [] }]);
  const libsOf = () => (saved[active].libs ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const setLibs = (list: string[]) => setFiles((l) => l.map((f, i) => (i === active ? { ...f, libs: list.join(', ') } : f)));
  const addLibrary = (name: string): string | null => {
    if (!library(name)) return 'Use a library name, optionally with @version or as alias.';
    if (!libsOf().includes(name)) setLibs([...libsOf(), name]);
    return null;
  };
  /** Brings existing source files into this project, in its language. */
  const addExisting = async () => {
    const picked = (await openTextFiles('', true)).filter((f) => readable(f.name, f.text.length, suffixes));
    const got = picked.length ? await importBackground(picked.map((f) => ({ path: f.name, text: f.text })), langs, lang) : null;
    if (!got) return;
    const merged = [...saved];
    const used = new Set(saved.map(f => f.name.toLowerCase()));
    for (const f of got.files) {
      let name = f.name;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${f.name}_${n}`;
      used.add(name.toLowerCase());
      merged.push({ ...f, name });
    }
    setOther((o) => [...o, ...got.other.filter((x) => !o.some((y) => y.path === x.path))]); setViewing(null);
    if (got.files.length) show(merged, saved.length);
    setToast(`Added ${got.files.length} of ${picked.length} files${got.other.length ? '; the rest are text files in the Explorer' : ''}`);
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
  const [storageError, setStorageError] = useState(false);
  const current = useMemo(() => ({ name: projectName, language: lang.id, mode, active, files: saved, other }),
    [projectName, lang.id, mode, active, saved, other]);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const persist = () => {
      void saveDraft(current).then(() => { if (alive) setStorageError(false); },
        () => { if (alive) setStorageError(true); });
    };
    const timer = window.setTimeout(persist, 250);
    window.addEventListener('pagehide', persist);
    return () => { alive = false; window.clearTimeout(timer); window.removeEventListener('pagehide', persist); };
  }, [current, ready]);
  const snapshot = useMemo(() => snapshotOf(current), [current]);
  const [clean, markClean] = useState<string[]>([]);
  const dirty = useMemo(() => !sameSnapshot(snapshot, clean), [snapshot, clean]);
  const markLoaded = (data: Draft) => markClean(snapshotOf(data));
  const newProject = () => { remember(); setOther([]); setViewing(null); nameProject('my-project'); show([{ name: 'main', program: [] }], 0); markLoaded({ name: 'my-project', language: lang.id, mode, files: [{ name: 'main', program: [] }], active: 0, other: [] }); };
  const sources = useMemo(() => {
    if (view !== 'native') return [];
    try { return sourceTree(saved, other); } catch { return []; }
  }, [saved, other, view]);
  const projectJson = () => JSON.stringify({ format: 'graft-1', name: projectName, language: lang.id, mode, files: saved, active, other });
  const projectEntries = (): [string, string][] => {
    const entries: [string, string][] = [['project.json', projectJson()]];
    for (const o of built()) entries.push([o.name, o.lines.map(l => l.text).join('\n')]);
    for (const f of sourceTree(saved, other)) entries.push(['sources/' + f.path, f.text]);
    const seen = new Set<string>();
    for (const [path] of entries) {
      if (!validPath(path) || seen.has(path.toLowerCase())) throw new Error('Invalid or duplicate project path ' + path);
      seen.add(path.toLowerCase());
    }
    return entries;
  };
  const exportArchive = () => {
    try {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(projectZip(projectEntries()));
      link.download = (projectName.replace(/[^\w.-]/g, '_') || 'project') + '.zip';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (e) { setToast(String(e)); }
  };
  const saveFolder = async () => {
    const now = snapshot;
    try {
      const path = await workspace.save(root, projectName, projectEntries());
      markClean(now); setToast(`Saved ${path}`);
    } catch (e) { setToast(String(e)); }
  };
  const [viewing, setViewing] = useState<number | null>(null);
  const saveSource = (text: string) => {
    const paths = [...other.map(f => f.path), ...saved.flatMap(f => f.original ? [f.original.path] : [])];
    const root = paths[0]?.split('/')[0] + '/';
    const prefix = paths.length && paths.every(path => path.startsWith(root)) ? root : '';
    const taken = new Set(paths.map(path => path.toLowerCase()));
    let path = prefix + 'source.' + lang.fileExtension;
    for (let i = 2; taken.has(path.toLowerCase()); i++) path = prefix + 'source' + i + '.' + lang.fileExtension;
    setOther([...other, { path, text, reason: 'Independent source file. Changes here leave blocks unchanged.' }]);
    setViewing(other.length);
  };
  const pendingImport = useRef<AbortController|null>(null);
  const [importStatus,setImportStatus]=useState('');
  /** Loads source files from any project. The originals are only read. */
  const loadSources = async (picked: { path: string; text: string }[]) => {
    if (!picked.length) return;
    if (picked.length === 1 && picked[0].path.endsWith('/project.json')) {
      try {
        const json = JSON.parse(picked[0].text);
        if (json?.format === 'graft-1' || Array.isArray(json?.files) && json.files[0]?.program) {
          loadProject(picked[0].text, picked[0].path); return;
        }
      } catch { /* regular text file */ }
    }
    pendingImport.current?.abort();
    const request=new AbortController();
    pendingImport.current=request;
    setImportStatus('Reading '+picked.length+' files');
    let got;
    try {
      got=await importBackground(picked,langs,undefined,request.signal,n=>setImportStatus('Converted '+n+' / '+picked.length));
      if (request.signal.aborted) return;
    } finally {
      if (pendingImport.current===request) { pendingImport.current=null; setImportStatus(''); }
    }
    if (!got) return;
    remember(); setOther(got.other); setViewing(null);
    const folder = picked[0].path.includes('/') ? picked[0].path.split('/')[0] : got.files[0]?.name ?? 'imported';
    nameProject(`${folder.replace(/[^A-Za-z0-9_-]/g, '-')}-graft`);
    if (got.files.length) { setLangId(got.language); show(got.files, got.active); }
    else { setLangId(got.language); show([{ name: 'main', program: [] }], 0); }
    setView('files');
    setToast(`Converted ${got.files.length} of ${picked.length} files to blocks${got.other.length ? '; the rest are text files in the Explorer' : ''}`);
  };
  const openAnyFolder = async () => {
    try { await loadSources(await openFolder((path, size) => readable(path, size, suffixes))); }
    catch (error) { setToast(String(error)); }
  };
  const openProject = async () => {
    const picked = await openTextFiles(['.json', ...Array.from(suffixes.keys(), x => '.' + x)].join(','), true);
    if (picked.length === 1 && picked[0].name.endsWith('.json')) loadProject(picked[0].text, picked[0].name);
    else await loadSources(picked.map((f) => ({ path: f.name, text: f.text }))).catch(e=>setToast(String(e)));
  };
  const loadProject = (text: string, source: string) => {
    try {
      const data = JSON.parse(text) as { language?: string; program?: Stmt[]; files?: SourceFile[]; active?: number; name?: string; mode?: ImportMode; other?: ForeignFile[] };
      if (!Array.isArray(data.program) && !(Array.isArray(data.files) && data.files.length && data.files.every(f => typeof f?.name === 'string' && Array.isArray(f.program)))) throw new Error('No Graft program found');
      if (data.files!==undefined) validateFiles(data.files);
      if (data.program!==undefined) validateProgram(data.program);
      if (data.active!==undefined && !Number.isSafeInteger(data.active)) throw Error('Invalid active file index.');
      if (data.name!==undefined && typeof data.name!=='string') throw Error('Invalid project name.');
      if (data.other !== undefined && (!Array.isArray(data.other) || !data.other.every(f => typeof f?.path === 'string' && validPath(f.path) && typeof f.text === 'string'))) throw new Error('Invalid project text files');
      setOther(Array.isArray(data.other) ? data.other : []); setViewing(null);
      if (data.mode === 'import' || data.mode === 'copy') setMode(data.mode);
      if (typeof data.name === 'string') nameProject(data.name);
      if (data.files?.every((x) => typeof x.name === 'string' && Array.isArray(x.program)) && data.files.length) {
        remember(); if (langs.some((l) => l.id === data.language)) setLangId(data.language!);
        const entry = data.files[data.active ?? 0] ? data.active ?? 0 : 0;
        show(data.files, entry);
        markLoaded({ name: data.name ?? projectName, language: data.language ?? lang.id, mode: data.mode ?? mode, files: data.files, active: entry, other: data.other ?? [] });
        return;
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

  const discoverApi = async () => {
    try {
      const [file]=await openTextFiles(apiFiles[lang.id],false);
      if (!file) return;
      const extension=libraryApi(lang.id,file.name,file.text);
      setEditorErr([]); setEditor(JSON.stringify(extendPack(lang,extension),null,2));
      setToast('Review '+extension.blocks.length+' API blocks before applying the pack. The module must be importable at runtime.');
    } catch(e) {setToast(String(e));}
  };
  const [preview,setPreview]=useState<(ReturnType<typeof patchSource>&{path:string})|null>(null);
  const [scratch,setScratch] = useState(false);
  const inspectSource=async()=>{
    try{
      const file=await chooseSource();
      if(!file)return;
      if(!validPath(file.name))throw Error('This filename cannot be saved in a Graft project.');
      const paths=[...saved.map(f=>f.original?.path),...other.map(f=>f.path)];
      if(paths.some(p=>p?.toLowerCase()===file.name.toLowerCase()))throw Error('A source with this filename is already in the project.');
      setOther([...other,{path:file.name,text:file.text,reason:'Imported as UTF-8 source'}]);
      setViewing(other.length);setView('files');setTab('code');
      if(display==='blocks')setDisplay('split');
    }catch(e){setToast(String(e));}
  };
  const convertSource=(i:number)=>{
    const file=other[i];
    const pack=suffixes.get(file.path.split('.').pop()!.toLowerCase());
    if(!pack){setToast('Load a language pack for this extension first.');return;}
    const result=importProject([{path:file.path,text:file.text}],langs,pack);
    const converted=result?.files[0];
    if(!converted?.program.length){setToast(result?.other[0]?.reason??'No executable blocks found.');return;}
    const used=new Set(saved.map(s=>s.name.toLowerCase()));
    const base=converted.name;
    for(let n=2;used.has(converted.name.toLowerCase());n++)converted.name=base+'_'+n;
    remember();setOther(other.filter((_,j)=>j!==i));setLangId(pack.id);
    show([...saved,converted],saved.length);
    if(display==='code')setDisplay('split');
    setToast('Converted with '+pack.name+'. Original source retained.');
  };
  const menus: Menu[] = [
    { label: 'Scratch', items: [{label:'Import or export .sb3',icon:'download',onClick:() => setScratch(true)}] },
    { label: 'File', items: [
      { label: 'New workspace', icon: 'file', onClick: blank }, ...SAMPLES.map((x, i) => ({ label: `Sample: ${x.title}`, icon: 'sparkle' as const, onClick: () => sample(i) })), { label:'Add any UTF-8 source file',icon:'upload',onClick:inspectSource }, { label: 'Open folder…', icon: 'upload', onClick: openAnyFolder }, { label: 'Open project or files…', icon: 'upload', onClick: openProject }, ...recent.map((r) => ({ label: `Recent: ${r.at}`, icon: 'file' as const, onClick: () => reopen(r) })), { label: 'Load language pack…', icon: 'upload', onClick: loadPack },
      ...(saved[active].original ? [{label:'Review original source edits', onClick:()=>{
          try {
            const original=saved[active].original!;
            const originalLanguage=suffixes.get(original.path.split('.').pop()!.toLowerCase())??lang;
            setPreview({...patchSource(original.text,saved[active].program,originalLanguage),path:original.path});
          } catch(e) {setToast(String(e));}
      }}] : []),
      ...(apiFiles[lang.id]?[{label:'Create API blocks from '+lang.name,onClick:discoverApi}]:[]),
      { label: 'Export language pack (JSON)', icon: 'download', onClick: exportPack },
      { label: 'Save project folder', icon: 'download', onClick: saveFolder }, { label: 'Export code', icon: 'download', onClick: async () => { for (const o of built()) await saveText(o.name, o.lines.map((l) => l.text).join('\n')); } },
      { label: 'Export project (ZIP)', icon: 'download', onClick: exportArchive },
      { label: 'Export project (JSON)', icon: 'download', onClick: () => saveText('project.json', projectJson()) } ] },
    { label:'Lab',items:modes.map(mode=>({label:mode,onClick:()=>{setPlaying(false);setLab(mode);}})) },
    { label: 'View', items: [
      { label:'Navigate project',kbd:'Ctrl+K',onClick:()=>setNavigate(true) },
      { label: 'Swap blocks & code', icon: 'swap', kbd: 'Ctrl+\\', onClick: swap }, { label: 'Reset layout', icon: 'reset', onClick: () => setLayout(DEFAULT_LAYOUT) },
      { label: 'Side panel', icon: 'panel', checked: view !== null, onClick: () => setView((v) => (v ? null : 'exec')) } ] },
    { label: 'Run', items: [{ label: 'Run', icon: 'play', kbd: 'F5', onClick: play }, { label: 'Step', icon: 'step', kbd: 'F10', onClick: step }, { label: 'Step back', icon: 'stepBack', onClick: back },
      { label: 'Pause', icon: 'pause', onClick: () => setPlaying(false) }, { label: 'Reset', icon: 'reset', kbd: 'Shift+F5', onClick: reset }] },
  ];

  const side: Record<PanelId, React.ReactNode> = {
    exec: <><ExecutionVisualizer steps={steps} idx={idx} speed={speed} onSpeed={setSpeed} onSeek={seek} />
      <TraceTools steps={steps} idx={idx} seek={seek} />
      <DebugExtras mem={cur?.memory} input={simInput} onInput={setSimInput} /> </>,
    native: <><p className="hint">Build entry &middot; {saved[entry].name}</p><RunnerPanel sources={sources} extra={extra} stdin={simInput} onStdin={setSimInput} key={lang.id} langId={lang.id} entry={nativeFiles[0].name} lines={nativeFiles[0].lines} expected={entry !== active || execution.error ? undefined : (steps[steps.length - 1]?.output ?? []).join('\n')} onError={(id) => { reset(); if (entry !== active) show(saved, entry); setFocus(id); }} /></>,
    projects: <><div className="form entry-settings">
      <label>Build and run from
        <select value={saved.findIndex(f => f.entry)} onChange={e => {
          const target = Number(e.target.value);
          setFiles(list => list.map((f, i) => ({ ...f, entry: i === target || undefined })));
        }}>
          <option value={-1}>Current file</option>
          {saved.map((f, i) => <option key={i} value={i}>{f.name}</option>)}
        </select>
      </label>
      <p className="hint">The editor and simulator follow the open file. Native Run and exports use this entry.</p>
      <button className="btn" onClick={exportArchive}>Export project ZIP</button>
      <button className="btn" onClick={async()=>{
        try {
          const copy=await workspace.previous(root,projectName);
          await saveText(projectName+'-previous.json',copy);
          setToast('Previous save exported. Open the JSON to inspect it.');
        } catch(e) { setToast(String(e)); }
      }}>Export previous desktop save</button>
    </div><ProjectPanel dirty={dirty} onNew={newProject} root={root} onRoot={changeRoot} name={projectName} onName={nameProject} onSave={saveFolder} onOpen={(json) => loadProject(json, projectName)} /></>,
    files: <><FileExplorer project={projectName} files={saved} active={active} outputs={outputs} shown={shown} onOpen={(i) => { if (i !== active) show(saved, i); else setTab('blocks'); }}
      onAdd={addNamed} onDelete={closeFile} onFunction={goToFunction} onOutput={(i) => { setViewing(null); setShown(i); setTab('code'); if (display === 'blocks') setDisplay('split'); }} other={other} onOther={(i) => { setViewing(i); setTab('code'); if (display === 'blocks') setDisplay('split'); }} onOpenFolder={openAnyFolder}
      onAddModule={addModule} onAddFiles={addExisting} onAddLibrary={addLibrary} onRemoveLibrary={(n) => setLibs(libsOf().filter((x) => x !== n))} />
      <div className="form build-settings">
        <label>Function linking<select value={mode} onChange={e => { setMode(e.target.value as ImportMode); setShown(0); }}>
          <option value="import">Import functions</option><option value="copy">Copy definitions</option></select></label>
        <label>Libraries<input placeholder="math, numpy as np" value={files[active].libs ?? ''} onChange={e => {
          const libs = e.target.value; setFiles(list => list.map((f, i) => i === active ? { ...f, libs } : f));
        }}/></label>
      </div></>,
    udf: <UdfPanel api={udfs} onUse={useFunction} />,
    tasks: <ChallengePanel looped={hasLoop} output={(steps[steps.length - 1]?.output ?? []).join('\n')} />,
    mem: <MemoryVisualizer mem={cur?.memory} prev={steps[idx - 1]?.memory} />,
    console: <>{cur?.plot&&<VectorPlot values={cur.plot}/>}<pre className="console">{(cur?.output ?? []).join('\n') || 'Output appears here when your program prints.'}</pre></>,
    learn: <><button className="btn" onClick={()=>{setPlaying(false);setLab('Block guide');}}>{lang.name} block guide</button><Coach key={active + '-' + load.n} steps={steps} index={idx} onSeek={seek} onView={setView} onSample={sample}
      complexity={cx.time} explanation={ex.items.find(x => x.id === cur?.blockId)?.text}/>
      <details className="walkthrough"><summary>Full walkthrough</summary><LearnPanel items={ex.items} concepts={ex.concepts} active={cur?.blockId} label={cur?.label} onFocus={setFocus} /></details></>,
    quality: <QualityPanel q={q} onFocus={setFocus} />,
    bigo: <ComplexityPanel c={cx} steps={steps.length} />,
    lang: <div className="list">
      {langs.map((l) => <button key={l.id} className={`item ${l.id === lang.id ? 'on' : ''}`} onClick={() => setLangId(l.id)}>{l.name}<small>.{l.fileExtension}</small>{isUser(l.id) && <em className="tag">{isBuiltin(l.id) ? 'edited' : 'pack'}</em>}</button>)}
      <div className="packinfo">
        <b>{lang.name} <small>v{lang.version}</small></b>
        <p>{({'tree-sitter':'Tree-sitter syntax checking',compiler:'Compiler syntax checking',parser:'Language parser',structural:'Structural syntax checks',templates:'Template parser only',unavailable:'Grammar unavailable · template fallback'})[grammarKind(lang)]} &middot; {lang.modules ? 'Module imports' : 'Copy definitions only'}</p>
        {lang.description && <p>{lang.description}</p>}
        <details><summary>{lang.customBlocks?.length??0} custom blocks</summary>
          {lang.customBlocks?.map(b=><details key={b.id}><summary>{b.message}</summary>
            <code>{b.code.open}</code><p>{b.tooltip}</p>{(b.nativeOnly||b.dynamic)&&<small>Native execution</small>}</details>)}
        </details>
        <BlockDesigner key={lang.id} pack={lang} review={pack=>{setEditorErr([]);setEditor(JSON.stringify(pack,null,2));}}/>
        {apiFiles[lang.id] && <button className="item link" onClick={discoverApi}>Create API blocks from {lang.name}</button>}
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
    { id: 'more', icon: 'more', label: 'More', on: view !== null && view !== 'exec' && view !== 'console', go: () => setView((v) => (v && v !== 'exec' && v !== 'console' ? null : 'learn')) },
  ];

  return (
    <div className="app" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void dropFiles(e.dataTransfer.files); } }}>
      <div className="titlebar">
        <div className="masthead" data-tauri-drag-region>
          {hasWindowControls && isMac && <WindowControls />}
          <MenuBar menus={menus} compact={mobile} />
          {!mobile && <>
            <span className="spacer" data-tauri-drag-region/>
            <button className="find-project" onClick={()=>setNavigate(true)} aria-label="Search project files" title="Search project (Ctrl+K)">
              <Icon d={ICONS.findProject} size={15}/> Search project <kbd>Ctrl K</kbd>
            </button>
            <button className="open-guide" onClick={()=>{setPlaying(false);setLab('Block guide');}}>
              <Icon d={ICONS.learn} size={16}/> Block guide
            </button>
          </>}
          {hasWindowControls && !isMac && <WindowControls />}
        </div>
        <div className="work-controls" data-tauri-drag-region>
        {!mobile && <div className="workspace-name">
          <button title="Projects" aria-label="Open projects" onClick={()=>select('projects')}><Icon d={ICONS.projects} size={18}/></button>
          <input aria-label="Project name" title="Project name" value={projectName} onChange={e => nameProject(e.target.value)} />
          {dirty && <i title="Unsaved project changes" />}
        </div>}
        <span className="spacer" data-tauri-drag-region />
        {!mobile && <div className="display-picker" role="group" aria-label="Editor layout">
          {(['blocks', 'split', 'code'] as const).map(choice => <button key={choice} aria-pressed={display === choice}
            onClick={() => setDisplay(choice)}><Icon d={ICONS[choice]} size={15}/>{choice.charAt(0).toUpperCase() + choice.slice(1)}</button>)}
        </div>}
        <span className="spacer" data-tauri-drag-region />
        {mobile && <span className="stepcount">{steps.length ? `${Math.max(idx + 1, 0)}/${steps.length}` : ''}</span>}
        <select className="language-choice" aria-label="Programming language" value={lang.id} onChange={e => setLangId(e.target.value)}>
          {langs.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <div className="runbar">
          <button title="Step back" aria-label="Step back" onClick={back} disabled={idx < 0}><Icon d={ICONS.stepBack} size={16} /></button>
          {playing ? <button title="Pause (F5)" aria-label="Pause" onClick={() => setPlaying(false)}><Icon d={ICONS.pause} size={16} /></button>
            : <button className="go" title="Run (F5)" aria-label="Run" onClick={play} disabled={!steps.length}><Icon d={ICONS.play} size={16} /><span className="hide-sm">Run</span></button>}
          <button title="Step (F10)" aria-label="Step" onClick={step} disabled={atEnd}><Icon d={ICONS.step} size={16} /><span className="hide-sm">Next line</span></button>
          <button title="Reset (Shift+F5)" aria-label="Reset" onClick={reset} disabled={idx < 0 && !playing}><Icon d={ICONS.reset} size={16} /></button>
        </div>
      </div></div>
      {!mobile && <StartHere canRun={!!steps.length} onExample={() => sample()} onRun={play} onStep={step} onGuide={() => { setPlaying(false); setLab('Block guide'); }} />}
      <div className="shell">
        {!mobile && <ActivityBar order={layout.dock} active={view} titles={TITLES} onSelect={select} onReorder={(dock) => setLayout((l) => ({ ...l, dock }))} />}
        {!mobile && view && <div className="sidebar"><div className="sidehead"><Icon d={ICONS[view]} size={14} />{TITLES[view]}<span className="spacer" />
          <button aria-label="Close panel" title="Close panel" onClick={() => setView(null)}><Icon d={ICONS.close} size={14} /></button></div><div className="sidebody">{side[view]}</div></div>}
        <div className="editor">
          <SplitView swapped={layout.swapped} split={layout.split} onSplit={(split) => setLayout((l) => ({ ...l, split }))} single={mobile ? tab : display === 'split' ? null : display}
            blocks={<div className="col"><div className="tabstrip codebar"><b className="pane-label">Blocks</b>{saved.map((f, i) => Math.abs(active - i) <= 12 && (i === active
              ? <span key={i} className="tab"><input aria-label="File name" value={f.name} size={Math.max(f.name.length, 4)} onChange={(e) => rename(e.target.value)} style={{ background: 'transparent', border: 0, color: 'inherit', font: 'inherit' }} />{saved.length > 1 && <button className="ibtn" title="Delete file (kept in Recent)" onClick={closeFile}>×</button>}</span>
              : <button key={i} className="ibtn" onClick={() => show(saved, i)}>{f.name}</button>))}<button className="ibtn" title="New file" onClick={addFile}>+</button><span className="spacer" />{storageError && <span role="alert">Autosave unavailable</span>}
              <button className="ibtn" title="Open learning guide" onClick={() => select('learn')}><Icon d={ICONS.learn} size={16} /><span>Learn</span></button></div>
              <div className="fill">{ready ? <BlocklyPane lang={lang} packs={langs} dark={theme.dark} activeId={cur?.blockId ?? focus} load={load} onProgram={setProgram} /> : <p className="hint">Loading languages…</p>}</div></div>}
            code={<div className="col">
              {(viewing !== null || output !== outputs[0]) && <div className="tabstrip"><button onClick={() => { setViewing(null); setShown(0); }}>&larr; Editor</button>
                <b>{viewing !== null ? other[viewing]?.path : output.name}</b></div>}
              <div className="fill">{viewing !== null && other[viewing] ? <div className="col"><p className="hint">{other[viewing].path}: {other[viewing].reason} <button className="btn" onClick={() => setViewing(null)}>Close</button></p><SourceRegions key={other[viewing].path} file={other[viewing]} convert={()=>convertSource(viewing)}
                  save={text=>setOther(list=>list.map((f,i)=>i===viewing?{...f,text}:f))} /></div> : output === outputs[0] ? <CodeView key={active} files={outputNames} onSaveSource={saveSource} onSelectFile={setShown} lines={lines} activeLine={activeLine} warnings={warnings} lang={lang} onApply={(prog) => { setLoad((s) => ({ n: s.n + 1, prog: prog.filter((p) => !(p.kind === 'function' && shared.some((x) => x.kind === 'function' && x.name === p.name))) })); if (mobile) setTab('blocks'); }} /> : <pre className="console">{output.lines.map((l) => l.text).join('\n')}</pre>}</div>
              {!mobile && <section className="live-output" data-open={outputOpen}>
                <header><button className="output-toggle" aria-expanded={outputOpen} onClick={()=>setOutputOpen(v=>!v)}>
                  <Icon d={ICONS.foldOutput} size={15}/>Output</button><span>{cur ? 'Step ' + (idx + 1) : 'Press Run to watch your code work'}</span><button onClick={() => setView('console')}>{cur?.plot?'Plot in console':'Console'} {'\u2197'}</button></header>
                {outputOpen&&<><pre aria-live="polite" data-empty={!cur?.output.length}>{cur?.output.length ? cur.output.slice(-4).join('\n') : 'Run the program to see its output here.'}</pre>
                {!!cur?.memory.variables.length && <div className="values">{cur.memory.variables.slice(-8).map((v, i) => <button key={i} onClick={() => setView('mem')} className={v.changed ? 'changed' : ''}>{v.name} = {v.value}</button>)}</div>}
                </>}
              </section>}
            </div>} />
        </div>
        {mobile && view && <div className="msheet-panel">
          <div className="grab" />
          <div className="chips-row" role="tablist">{layout.dock.map((id) => <button key={id} role="tab" aria-selected={id === view} className={id === view ? 'on' : ''} onClick={() => setView(id)}><Icon d={ICONS[id]} size={15} />{TITLES[id]}</button>)}</div>
          <div className="sidebody">{side[view]}</div></div>}
      </div>
      {mobile
        ? <nav className="bottomnav" aria-label="Main">{nav.map((n) => <button key={n.id} className={n.on ? 'on' : ''} aria-pressed={n.on} onClick={n.go}><Icon d={ICONS[n.icon]} size={20} /><span>{n.label}</span></button>)}</nav>
        : <footer className="statusbar">
          <span className="execution-state" data-running={playing}>{steps.length ? `Step ${Math.max(idx + 1, 0)}/${steps.length}` : 'Ready'}</span><span className="spacer" />
          <button onClick={() => setView('bigo')}><Icon d={ICONS.bigo} size={13} />Speed {cx.time}</button>
          <button onClick={() => setView('quality')}><Icon d={ICONS.quality} size={13} />Code tips {q.score}</button>
          <button onClick={swap}><Icon d={ICONS.swap} size={13} />Swap panes</button>
          <button onClick={() => setView('theme')}><Icon d={ICONS.theme} size={13} />{theme.name}</button>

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
      {lab && <StudioLab mode={lab} practice={program=>{
        const names=new Set(saved.map(f=>f.name.toLowerCase()));
        let i=1;
        while(names.has('practice_'+i))i++;
        addNamed('practice_'+i,program);
        setLab(null);reset();setDisplay('split');
      }} files={saved} active={active} graph={graph} program={full} langs={langs} lang={lang}
        steps={steps} index={idx} input={simInput} close={()=>setLab(null)} seek={i=>{seek(i);setView('exec');}}
        jump={(file,id)=>{
          setLab(null); reset();setViewing(null);setShown(0);
          if(file!==active) show(saved,file);
          setTab('blocks');if(display==='code')setDisplay('split');setFocus(id);
        }}/>}
      {navigate && <Navigate files={saved} keywords={lang.highlight?.keywords??[]} replace={updated=>{
        remember(); show(updated,active); setToast('Renamed function in block files.');
      }} graph={graph} menus={menus} close={()=>setNavigate(false)} jump={(file,id)=>{
        reset(); setViewing(null); setShown(0);
        if (file!==active) show(saved,file);
        setTab('blocks'); if (display==='code') setDisplay('split');
        setFocus(id);
      }}/>}
      {preview && <PatchPreview plan={preview} close={()=>setPreview(null)}/>}
      {scratch && <ScratchDialog program={saved[active].program} name={saved[active].name} close={() => setScratch(false)}
        add={(prog) => {
          const names = new Set(saved.map(f => f.name.toLowerCase()));
          let name = 'scratch';
          for (let i=2; names.has(name); i++) name='scratch'+i;
          const error = addNamed(name,prog);
          if (error) throw Error(error);
          setDisplay('split');
        }} />}
      {importStatus && <div className="toast" role="status">{importStatus} <button className="btn" onClick={()=>pendingImport.current?.abort()}>Cancel</button></div>}
      {!importStatus && toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
