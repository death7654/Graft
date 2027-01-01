import {ExtensionCatalog} from './components/learn/ExtensionCatalog';
import {useControls,StudySettings,chord} from './components/layout/StudySettings';
import {useStudyPanel} from './components/layout/StudyPanel';
import {BuildStudio} from './components/project/BuildStudio';
import {WorkspaceTimeline,type Point} from './components/project/WorkspaceTimeline';
import {useFileTrail} from './components/project/useFileTrail';
import {useReplay} from './components/debug/useReplay';
import {useProjectSymbols} from './analysis/useProjectSymbols';
import {PackBrowser} from './components/learn/PackBrowser';
import {translationIssues} from './languages/translation';
import {ProjectSession} from './services/projectSession';
import type {OpenedProject} from './services/tauriBridge';
import {archiveEntries,type ProjectEntry} from './services/sourceBytes';
import {withEntry,requiresStart,chooseEntry} from './languages/startPoint';
import {cleanSavedFiles,withoutCommentBlocks} from './languages/comments';
import {completionIndex} from './languages/complete';
import {installedPackages} from './services/tauriBridge';
import {BeginnerHint} from './components/learn/BeginnerHint';
import WorkspaceTour from './components/learn/WorkspaceTour';
import Dashboard,{type HomeAction,type HomePage} from './components/learn/Dashboard';
import StartHere,{LearningGuide,type GuidePage} from './components/learn/StartHere';
import {VectorPlot} from './components/lab/VectorPlot';
import {BlockDesigner} from './components/code/BlockDesigner';
import {SourceRegions} from './components/code/SourceRegions';
import {chooseSource} from './services/tauriBridge';
import {StudioLab,modes,type Mode} from './components/lab/StudioLab';
import {prepareWorkspace} from './services/openWorkspace';
import {apiFiles} from './languages/apiFiles';
import { WindowControls, hasWindowControls, isMac } from './components/layout/WindowControls';
import { TraceTools } from './components/debug/TraceTools';
import { Navigate } from './components/project/Navigate';
import {SymbolSearch} from './analysis/symbolSearch';
import { PatchPreview } from './components/project/PatchPreview';
import {ProjectHistory,changesTabs,type ProjectEdit,type ProjectState} from './services/projectHistory';
import {commitFile,dispatchFile,type FileEdit} from './components/blockly/fileCommands';
import { reviewSource } from './languages/patch';
import { ScratchDialog } from './components/project/ScratchDialog';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {EditorDrafts,scheduleDraftWrites} from './services/editorDrafts';
import {ProgramCommands} from './components/blockly/programCommands';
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
import {Course} from './components/learn/Course';
import {History} from './components/learn/History';
import {incomplete} from './components/learn/curriculum';
import { ChallengePanel } from './components/learn/ChallengePanel';
import { DebugExtras } from './components/debug/DebugExtras';
import { breakpoints, registerBreakpointMenu } from './components/debug/breakpoints';
import { importBackground } from './languages/background';
import { importProject, languageIndex, readable, type ForeignFile } from './languages/importProject';
import { FileExplorer } from './components/files/FileExplorer';
import { ProjectPanel } from './components/project/ProjectPanel';
import { UdfPanel } from './components/udf/UdfPanel';
import { useUdfs } from './hooks/useUdfs';
import {SupportDialog} from "./components/SupportDialog";
import { DraftSession, draftOwner, draftSlot, switchDraft, listDrafts, type DraftSummary, saveDraft, snapshotOf, sameSnapshot, type Draft } from './services/drafts';
import {reviewArchive} from './services/reviewArchive';
import {isDataset} from './services/dataset';
import { sourceTree } from './languages/sourceTree';
import { projectZip, validPath } from './services/archive';
import { library, selectedLibrary } from './languages/libraries';
import { grammarKind } from './languages/syntax';
import { parseCode } from './languages/parser';
import { SAMPLES, sampleProgram } from './languages/samplePrograms';
import { walkStmts, walkExpr, exprsOf } from './types/ast';
import { buildProject, resolveModules, entryOf, type ImportMode, type SourceFile } from './languages/project';
import { RunnerPanel } from './components/runner/RunnerPanel';
import { Coach } from './components/learn/Coach';
import {Appearance,useAppearance} from './components/layout/Appearance';
import {chooseExperience,initial as defaultGeometry,SidebarDivider,useGeometry} from './components/layout/Geometry';
import { analyzeComplexity } from './analysis/complexity';
import { explain } from './analysis/explain';
import { lint } from './analysis/lint';
import { ComplexityPanel, LearnPanel, QualityPanel } from './components/analysis/Panels';
import type { PanelId, Stmt, WorkspaceLayout } from './types';

const DEFAULT_LAYOUT: WorkspaceLayout = { swapped: false, split: 0.58, dock: ['learn', 'files', 'exec', 'tasks', 'bigo', 'mem', 'console', 'quality', 'native', 'projects', 'udf', 'lang', 'theme'] };
const RECENT_LIMIT = 5;
const TITLES: Record<PanelId, string> = { exec: 'Run & Debug', native: 'Native Run', tasks: 'Challenges', udf: 'My Functions', projects: 'Projects', files: 'Explorer', mem: 'Memory', console: 'Console', learn: 'Learn', quality: 'Code Quality', bigo: 'Big-O', lang: 'Language', theme: 'Appearance' };
const storedLang = () => { try { return localStorage.getItem('graft-lang') ?? 'python'; } catch { return 'python'; } };
registerBreakpointMenu();
const storedFiles = (): { files: SourceFile[]; active: number } => {
  try { const s = JSON.parse(localStorage.getItem('graft-files') ?? ''); if (s.files[s.active]) return s; } catch { /* first run */ }
  return { files: [{ name: 'main', program: [] }], active: 0 };
};
const MQ = '(max-width: 720px), (pointer: coarse) and (max-width: 960px)';
const isMobile = () => typeof window !== 'undefined' && window.matchMedia(MQ).matches;

function useMobile() {
  const [m, setM] = useState(isMobile);
  useEffect(() => { const q = window.matchMedia(MQ); const f = () => setM(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return m;
}

export default function App({ draft }: { draft?: Draft } = {}) {
  const mobile = useMobile();
  const {settings,set:changeControls}=useControls();
  const keys=settings.keys;
  const visibleControl=(key:string)=>!settings.hidden.includes(key);
  const { langs, ready, problems, install, remove, isUser, isBuiltin, bundles } = useLanguagePacks();
  useEffect(() => {
    if (!ready || !isTauri()) return;
    // Hidden webviews may suspend animation frames. Signal after React commits.
    const timer = window.setTimeout(() => {
      void invoke('workspace_ready').catch(error => console.error('Could not show Graft', error));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [ready]);
  const [langId, setLangId] = useState(() => draft?.language ?? storedLang());
  const {prefs,setPrefs,theme}=useAppearance();
  const [geometry,setGeometry]=useGeometry();
  const layout={...DEFAULT_LAYOUT,split:geometry.split,swapped:geometry.swapped};
  const [expandedPanel,expandPanel]=useState(false);
  const panelTabs=useRef<HTMLDivElement>(null);
  const [view, setView] = useState<PanelId | null>(()=>!mobile&&geometry.experience?.mode==='Beginner'&&geometry.display==='blocks'?'console':null);
  useEffect(()=>{
    if(!mobile||!view){expandPanel(false);return;}
    const tabs=panelTabs.current;
    const current=tabs?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(tabs&&current)tabs.scrollLeft+=current.getBoundingClientRect().left-tabs.getBoundingClientRect().left-(tabs.clientWidth-current.offsetWidth)/2;
  },[mobile,view]);
  const [dock,setDock]=useState<PanelId|null>(()=>{
    try{
      const name=localStorage.getItem('graft-last-panel') as PanelId;
      return DEFAULT_LAYOUT.dock.includes(name)?name:null;
    }catch{return null;}
  });
  useEffect(()=>{
    if(view&&view!=='theme'){
      setDock(view);
      try{localStorage.setItem('graft-last-panel',view);}catch{/* Session only */}
    }
  },[view]);
  const [focusMode,setFocusMode]=useState(false);
  useEffect(()=>{if(view||mobile)setFocusMode(false);},[view,mobile]);
  const {display,output:outputOpen}=geometry;
  const setDisplay=useCallback((display:typeof geometry.display)=>setGeometry(g=>({...g,display})),[setGeometry]);
  const [tab, setTab] = useState<'blocks' | 'code'>(()=>geometry.display==='code'?'code':'blocks');
  const [initial] = useState(() => {
    const data=draft??storedFiles();
    return {...data,files:cleanSavedFiles(data.files)};
  });
  const [program, setProgram] = useState<Stmt[]>(initial.files[initial.active].program);
  const [idx, setIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [projectHistory]=useState(()=>{
    const history=new ProjectHistory();
    if(draft)history.restore(draft,draft.journal);
    return history;
  });
  const [commands]=useState(()=>new ProgramCommands(draft?.histories));
  const [load, setLoad] = useState<{ n: number; prog?: Stmt[] }>(draft ? { n: 1, prog: initial.files[initial.active].program } : { n: 0 });
  const [editor, setEditor] = useState<string | null>(null);
  const [editorErr, setEditorErr] = useState<string[]>([]);
  const [report, setReport] = useState<{ title: string; errors: string[]; warnings: string[] } | null>(null);
  const [toast, setToast] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [focus, setFocus] = useState<string>();
  const [focusRequest,requestFocus]=useState(0);


  const suffixes = useMemo(() => languageIndex(langs), [langs]);
  const [folderCatalog,setFolderCatalog]=useState<Record<string,string[]>>({});
  const [catalog,setCatalog]=useState<{lang:string;items:string[]}>({lang:'',items:[]});
  const [scan,setScan]=useState(0);
  const missingPack=ready&&!langs.some(l=>l.id===langId);
  const lang = langs.find((l) => l.id === langId) ?? langs[0];
  const [recoveryNote,recoveryStatus]=useState('');
  useEffect(()=>{
    let current=true;
    installedPackages(lang.id).then(items=>{
      if(current)setCatalog({lang:lang.id,items});
    }).catch(error=>{if(current)setToast('Package discovery failed. '+String(error));});
    return ()=>{current=false;};
  },[lang.id,scan]);
  const packages=useMemo(()=>[...new Set([...(folderCatalog[lang.id]??[]),...(catalog.lang===lang.id?catalog.items:[])])].sort(),[lang.id,catalog,folderCatalog]);
  const refreshPackages=()=>setScan(n=>n+1);
  useMemo(() => setCustomIndex(langs), [langs]); // analysis and the simulator look custom blocks up here
  const [files, setFiles] = useState(initial.files);
  const [active, setActive] = useState(initial.active);
  const [editors,setEditors]=useState(()=>new EditorDrafts(draft?.editors,initial.files.length,draft?.regions,draft?.other));
  const editorCount=useSyncExternalStore(editors.subscribe,editors.size);
  const [other, setOther] = useState<ForeignFile[]>(() => { if (draft) return draft.other; try { return JSON.parse(localStorage.getItem('graft-other') ?? '[]'); } catch { return []; } });
  const saved = useMemo(() => files.map((f,i)=>withEntry(i===active?{...f,program}:f,lang)), [files,active,program,lang,ready]);
  const startDialog=useRef<HTMLDialogElement>(null);
  const [startError,setStartError]=useState('');
  const languageChange=(id?:string)=>id&&id!==lang.id?{
    language:id,mains:requiresStart(id)!==requiresStart(lang.id)?saved.map(()=>false):undefined
  }:{};
  const switchLanguage=(id:string)=>{
    if(id!==lang.id)editProject({kind:'language',...languageChange(id)});
  };
  useEffect(()=>commands.subscribe(event=>{
    if(event.type!=='restored')return;
    if(event.pin)projectHistory.forgetTarget();
    setFiles(list=>commitFile(list,active,event));
    setProgram(event.program);
    setIdx(-1);
    setPlaying(false);
    setFocus(undefined);
  }),[commands,active]);
  const needsStart=requiresStart(lang.id)&&!saved[active].hasMain;
  /* Functions defined in the other files can be called from this one. */
  const graph = useMemo(() => resolveModules(saved, active), [saved, active]);
  const { shared } = graph;
  const definitionIndex=useProjectSymbols(saved,other,lang.id,graph);
  const {symbols}=definitionIndex;
  const completions=useMemo(()=>completionIndex(graph,packages,lang.id,symbols,lang.customBlocks),[graph,packages,lang,symbols]);
  const full = useMemo(() => [...graph.sharedNamespaces, ...shared, ...program], [graph, shared, program]);
  const udfs = useUdfs();
  const [projectName, setProjectName] = useState(() => draft?.name ?? localStorage.getItem('graft-project-name') ?? 'my-project');
  const nameProject = (n: string) => { setProjectName(n); try { localStorage.setItem('graft-project-name', n); } catch { /* storage unavailable */ } };
  const [disk]=useState(()=>new ProjectSession());
  const [diskError,setDiskError]=useState('');
  const forgetDisk=()=>{disk.reset();setDiskError('');};
  const [root, setRoot] = useState(() => localStorage.getItem('graft-root') ?? '');
  const changeRoot = (r: string) => { setRoot(r); try { localStorage.setItem('graft-root', r); } catch { /* storage unavailable */ } };
  const [mode, setMode] = useState<ImportMode>(draft?.mode ?? 'import');
  const [shown, setShown] = useState(0);
  const { outputs, warnings } = useMemo(() => {
    const built=buildProject(saved,active,lang,mode,projectName,graph);
    for(const file of graph.queue){
      const source=langs.find(l=>l.id===file.appliedSource?.language);
      if(source && source.id!==lang.id){
        for(const issue of translationIssues(file.program,source,lang))
          built.warnings.push(file.name+' ['+issue.severity+'] '+issue.message);
      }
    }
    return built;
  },[saved,active,lang,mode,projectName,graph,langs]);
  const entry = entryOf(saved, active, requiresStart(lang.id));
  const built = () => entry === active ? outputs : buildProject(saved, entry, lang, mode, projectName).outputs;
  const nativeFiles = useMemo(() => view === 'native' ? built() : outputs, [view, entry, outputs]);
  const extra = useMemo(() => view === 'native' ? nativeFiles.slice(1).map(o => ({
    name: o.name, content: o.lines.map(l => l.text).join('\n'),
  })) : [], [view, nativeFiles]);
  const lines = outputs[0].lines;
  const outputNames = useMemo(() => outputs.map(o => o.name), [outputs]);
  const output = outputs[shown] ?? outputs[0];
  const [simInput, setSimInput] = useState('');
  const execution = useMemo(() => {
    try {
      let external=saved.some(f=>f.libs?.trim());
      if (!external) walkStmts(full,s=>{ if (s.kind==='custom' && /\.(code|wrap)$/.test(s.block)) external=true; });
      return { steps: runProgram(full, 400, simLookup, simInput.split(/\s+/).filter(Boolean), external,
        new Map(other.map(f=>[f.path,f.text])),saved[active].hasMain&&requiresStart(lang.id)?'main()':'module',lang.collections,
        mode==='import'&&lang.modules?graph:undefined,lang.id), error: '' }; }
    catch (error) {
      // A malformed or unsupported program must not crash the React render tree.
      return { steps: [] as ReturnType<typeof runProgram>, error: error instanceof Error ? error.message : 'Program execution failed' };
    }
  }, [full, langs, simInput, saved, other,active,lang,mode,graph]);
  const steps = execution.steps;
  useEffect(() => { if (execution.error) setToast(`Execution error: ${execution.error}`); }, [execution.error]);
  const cur = steps[idx];
  const [course,setCourse]=useState(false);
  const hasLoop=steps.some(s=>s.inLoop);
  const cx = useMemo(() => analyzeComplexity(full), [full]);
  const q = useMemo(() => lint(full), [full, langs]);
  const ex = useMemo(() => explain(full), [full, langs]);
  const [pickedLine,setPickedLine]=useState<number>();
  const lineOwners=useMemo(()=>lines.map(line=>line.blockId??(
    saved[active].hasMain&&requiresStart(lang.id)&&line.scaffold&&
    /\b(?:main|Main)\s*\(/.test(line.text)?'graft:entry':undefined
  )),[lines,saved,active,lang.id]);
  const lineByBlock = useMemo(() => {
    const index = new Map<string,number>();
    lineOwners.forEach((id,i)=>{if(id&&!index.has(id))index.set(id,i);});
    return index;
  },[lineOwners]);
  const activeLine=cur?lineByBlock.get(cur.blockId)??-1:
    pickedLine!==undefined&&lineOwners[pickedLine]===focus?pickedLine:focus?lineByBlock.get(focus)??-1:-1;
  const pickStatement=(id?:string,line?:number)=>{
    if(playing)return;
    setIdx(-1);
    setPickedLine(line);
    setFocus(id);
    if(line!==undefined&&id)requestFocus(n=>n+1);
  };

  useEffect(() => { setIdx(-1); setPlaying(false); }, [program]);
  useEffect(() => { if(ready&&!missingPack)try { localStorage.setItem('graft-lang', lang.id); } catch { /* storage unavailable */ } }, [lang.id,ready,missingPack]);
  useEffect(() => { void packStore.folder().then(setFolder); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 4500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    if (!playing) return;
    const next=idx+1;
    if(next>=steps.length){setPlaying(false);return;}
    const t=setTimeout(()=>{
      setIdx(next);
      if(next===steps.length-1||breakpoints.has(steps[next].blockId))setPlaying(false);
    },1000/speed);
    return ()=>clearTimeout(t);
  }, [playing,speed,steps,idx]);

  const [baseline,pin]=useState<import('./analysis/performance').Baseline>();
  const [lab,setLab]=useState<Mode|null>(null);
  const [navigate,setNavigate]=useState<boolean|'commands'>(false);
  const [helpSearch,setHelpSearch]=useState('');
  const [symbolSearch]=useState(()=>new SymbolSearch());
  useEffect(()=>()=>symbolSearch.dispose(),[symbolSearch]);
  const swap = useCallback(() => setGeometry(l=>({...l,swapped:!l.swapped})), []);
  const step = useCallback(() => {
    if(needsStart)return startDialog.current?.showModal();
    setIdx(i=>Math.min(i+1,steps.length-1));
  }, [steps.length,needsStart]);
  const back = () => { setPlaying(false); setIdx((i) => Math.max(i - 1, -1)); };
  const reset = useCallback(() => { setIdx(-1); setPlaying(false); }, []);
  const play = useCallback(() => { if(needsStart)return startDialog.current?.showModal(); if (idx >= steps.length - 1) setIdx(-1); setPlaying(true); }, [idx, steps.length,needsStart]);
  const seek = (i: number) => { setPlaying(false); setIdx(Math.max(-1, Math.min(i, steps.length - 1))); };
  const replay=useReplay(steps,idx,seek);
  useEffect(()=>{
    document.documentElement.toggleAttribute('data-replay-quiet',replay.quiet);
    return ()=>document.documentElement.removeAttribute('data-replay-quiet');
  },[replay.quiet]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.defaultPrevented||document.querySelector('dialog[open]')) return;
      if(e.isComposing||e.repeat)return;
      const key=chord(e);
      if(key===keys.Focus&&!isMobile()){setView(null);setFocusMode(value=>!value);}
      else if(key===keys.Lab){setPlaying(false);setLab('Architecture');}
      else if(key===keys.Palette){setPlaying(false);setNavigate('commands');}
      else if(key===keys.Search)setNavigate(true);
      else if(key===keys.Swap)swap();
      else if(key===keys.Reset)reset();
      else if(key===keys.Run){if(playing)setPlaying(false);else play();}
      else if(key===keys.Step)step();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [swap, play, step, reset, playing,keys]);

  const [recent, setRecent] = useState<{ at: string; language: string; program: Stmt[]; project?:Draft }[]>(() => { try { const items=JSON.parse(localStorage.getItem('graft-recent') ?? '[]'); return Array.isArray(items)?items.filter(r=>r&&typeof r.at==='string'&&typeof r.language==='string'&&Array.isArray(r.program)).slice(0,RECENT_LIMIT):[]; } catch { return []; } });
  // Only publish file metadata and reset playback after staging and live
  // conversion both succeed. Code Apply lets the editor display errors inline.
  const applyFile=(edit:FileEdit)=>{
    const change=dispatchFile(commands,saved,active,lang.id,edit);
    if(change.pin)projectHistory.forgetTarget();
    setFiles(list=>commitFile(list,active,change));
    setProgram(change.program);
    setFocus(undefined);
    reset();
  };
  const tryFile=(edit:FileEdit)=>{
    try{applyFile(edit);return true;}
    catch(error){setToast(error instanceof Error?error.message:String(error));return false;}
  };
  /** Keeps the program that is about to be replaced. */
  const remember = (project?:Draft) => {
    if(editors.size())project={...(project??current),editors:editors.snapshot(),regions:editors.regionSnapshot()};
    if (!program.length&&!project) return;
    const next = [{ at: new Date().toLocaleString(), language: lang.id, program:project?.files[project.active]?.program??program, project }, ...recent].slice(0, RECENT_LIMIT);
    setRecent(next); try { localStorage.setItem('graft-recent', JSON.stringify(next)); } catch { setToast('Recent snapshot available only until you close Graft.'); }
  };
  const rememberWorkspace=()=>{
    try{
      const files=current.files.slice();
      const file=files[active];
      const live=commands.snapshotProgram(active,lang.id,file.program);
      files[active]=withEntry({...file,program:live},lang);
      const outgoing={...current,files};
      remember({...outgoing,journal:projectHistory.snapshot(outgoing),
        histories:commands.histories(),editors:editors.snapshot(),regions:editors.regionSnapshot()});
      return true;
    }catch(error){
      setToast('Could not capture the current workspace. '+String(error));
      return false;
    }
  };
  const reopen = (r: (typeof recent)[number]) => { if(!rememberWorkspace())return; if (langs.some((l) => l.id === r.language)) setLangId(r.language);
    if(r.project){
      forgetDisk();
      const data=r.project;
      projectHistory.restore(data,data.journal); commands.resetHistory(data.histories); setEditors(new EditorDrafts(data.editors,data.files.length,data.regions,data.other));
      nameProject(data.name);setOther(data.other);setMode(data.mode);reset();setFocus(undefined);
      setProjectEpoch(n=>n+1);show(cleanSavedFiles(data.files),data.active);return;
    }
    const restored=withoutCommentBlocks(r.program);
    if(r.language===lang.id){
      if(!tryFile({kind:'recent',program:restored}))return;
    }else{
      show(saved.map((file,i)=>i===active?{...file,program:restored,hasMain:false,appliedSource:undefined}:file),active);
    }
    setTab('blocks'); };
  const show = (list: SourceFile[], i: number) => { setFocus(undefined); setViewing(null); setProgram(list[i].program); setFiles(list); setActive(i); setShown(0); setLoad((s) => ({ n: s.n + 1, prog: list[i].program })); setTab('blocks'); };
  const editProject=(action:ProjectEdit|'undo'|'redo',consumeDraft=false)=>{
    const replay=typeof action==='string';
    const edit=replay?projectHistory.peek(action==='redo')?.edit:action;
    if(!edit)return;
    try{
      const tabs=changesTabs(edit);
      const attachments='attachments' in edit&&!!edit.attachments;
      if(replay&&'language' in edit&&edit.language&&!langs.some(l=>l.id===edit.language))
        throw Error('Install the '+edit.language+' pack to replay this action.');
      // Capture the live blocks before remounting the active file.
      const state:ProjectState={
        files:tabs&&ready?saved.map((file,i)=>i===active?{...file,program:commands.currentProgram()}:file):saved,
        active,name:projectName,mode,language:lang.id,other,
        regions:tabs||attachments||(replay&&edit.kind==='source')?editors.regionSnapshot():[],
        editors:tabs||attachments?editors.snapshot():[],histories:tabs?commands.histories():[]
      };
      if(edit.kind==='refactor'&&lang.highlight?.keywords?.includes(edit.to))
        throw Error('Reserved keyword in the current language.');
      const prepare=edit.kind==='refactor'?(candidate:ProjectState)=>{
        candidate.files.forEach((file,index)=>{
          if(file===state.files[index])return;
          try{commands.stage(file.program,!!file.hasMain&&requiresStart(lang.id));}
          catch(error){throw Error(file.name+': '+(error instanceof Error?error.message:String(error)));}
        });
      }:undefined;
      const next=replay?projectHistory.replay(state,action==='redo',prepare):
        projectHistory.perform(state,action,Date.now(),prepare);
      if(!next)return;
      if(next.language&&next.language!==lang.id){setLangId(next.language);reset();}
      if(tabs||attachments){
        const buffers=new EditorDrafts(next.editors,next.files.length,next.regions,next.other);
        if(consumeDraft)buffers.edit(active,lang.id,null);
        setEditors(buffers);
        setProjectEpoch(n=>n+1);
      }
      if(edit.kind==='source')setOther(next.other??[]);
      if(attachments){
        setOther(next.other??[]);
        setViewing(null);
      }
      if(tabs){
        commands.resetHistory(next.histories);
        reset();
        show(next.files,next.active);
      }else if(next.files!==state.files){
        setFiles(next.files);
        reset();
      }
      if(edit.kind==='convert'&&edit.attachments?.add.length){
        setViewing(edit.attachments.at);
        setTab('code');
        if(display==='blocks')setDisplay('split');
      }
      if(next.name!==projectName)nameProject(next.name);
      if(next.mode!==mode){setMode(next.mode);setShown(0);}
      return true;
    }catch(error){
      if(edit.kind==='refactor'&&!replay)throw error;
      setToast(error instanceof Error?error.message:String(error));
      return false;
    }
  };
  const renameProject=(value:string)=>{editProject({kind:'name',value});};
  const insertFile=(file:SourceFile)=>editProject({kind:'insert',index:saved.length,data:{file}});
  const addFile = () => { let n = saved.length + 1; while (saved.some((f) => f.name === `file${n}`)) n++; insertFile({name:`file${n}`,program:[]}); };
  const addNamed = (typed: string, program: Stmt[] = []): string | null => {
    // "helpers.rs" also switches the project to the language that writes .rs files
    const [name, extension, ...rest] = typed.split('.');
    const target = extension ? suffixes.get(extension.toLowerCase()) : undefined;
    if (rest.length || (extension !== undefined && !target)) return 'No language pack writes that file type';
    if (!/^[A-Za-z_]\w*$/.test(name)) return 'Use letters, digits and _, starting with a letter';
    if (saved.some((f) => f.name.toLowerCase() === name.toLowerCase())) return 'A file with that name already exists';
    const added=target&&target.id!==lang.id
      ?editProject({kind:'import',blocks:{at:saved.length,drop:0,add:[{name,program}]},...languageChange(target.id)})
      :insertFile({name,program});
    if(!added)return 'Could not add this file.';
    return null;
  };
  /** Opens the file that holds a function and highlights its block. */
  const goToFunction = (i: number, name: string) => {
    if (i !== active) show(saved, i); else setTab('blocks');
    const fn = saved[i].program.find((s) => s.kind === 'function' && s.name === name);
    if(fn){
      reset();setFocus(fn.id);requestFocus(n=>n+1);
      if(display==='code')setDisplay('split');
    }
  };
  /** A module is a file that starts with a function other files can call. */
  const addModule = (name: string) => addNamed(name, [{ id: `m${Date.now()}`, kind: 'function', name: `${name.split('.')[0]}_function`, params: [], body: [] }]);
  const libsOf = () => (saved[active].libs ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const setLibs = (list:string[])=>{editProject({kind:'libraries',index:active,value:list.join(', ')});};
  const addLibrary = (name: string): string | null => {
    const item=library(name);
    if (!item) return 'Use a library name, optionally with @version or as alias.';
    if(lang.id==='python'&&item.version&&/^[~^]/.test(item.version))return 'Choose an exact Python version, such as numpy@2.1.0.';
    const selection=selectedLibrary(name,packages,lang.id);
    const list=libsOf();
    const previous=list.findIndex(spec=>{
      const old=library(spec);
      return !item.raw&&old&&!old.raw&&old.name===item.name&&old.alias===item.alias;
    });
    if(previous>=0)list[previous]=selection;
    else if(!list.includes(selection))list.push(selection);
    setLibs(list);
    return null;
  };
  /** Brings existing source files into this project, in its language. */
  const pickText=(accept:string,multiple:boolean)=>openTextFiles(accept,multiple).catch(error=>{
    setToast(String(error));return [];
  });
  const [projectEpoch,setProjectEpoch]=useState(0);
  useEffect(()=>pin(undefined),[projectEpoch]);
  // File selection and parsing may outlive the originating workspace.
  const pendingTarget=useRef({projectEpoch,saved,other,lang,editProject});
  pendingTarget.current={projectEpoch,saved,other,lang,editProject};
  const importTarget=()=>{
    const latest=pendingTarget.current;
    if(latest.projectEpoch!==projectEpoch||latest.lang.id!==lang.id){
      setToast('The workspace changed. Select the files again in the current workspace.');
      return;
    }
    return latest;
  };
  const addExisting = async () => {
    const picked = (await pickText('', true)).filter((f) => readable(f.name, f.text.length, suffixes));
    const got = picked.length ? await importBackground(picked.map((f) => ({ path: f.name, text: f.text, encoding:f.encoding })), langs, lang)
      .catch(error=>{setToast(String(error));return null;}) : null;
    if (!got) return;
    const target=importTarget();
    if(!target)return;
    const merged:SourceFile[]=[];
    const used = new Set(target.saved.map(f => f.name.toLowerCase()));
    for (const f of got.files) {
      let name = f.name;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${f.name}_${n}`;
      used.add(name.toLowerCase());
      merged.push({ ...f, name });
    }
    const paths=new Set(target.other.map(f=>f.path.toLowerCase()));
    const attachments=got.other.filter(file=>{
      const path=file.path.toLowerCase();
      if(paths.has(path))return false;
      paths.add(path);
      return true;
    });
    if(!merged.length&&!attachments.length){setToast('No new files to add.');return;}
    if(!target.editProject({kind:'import',
      blocks:merged.length?{at:target.saved.length,drop:0,add:merged}:undefined,
      attachments:attachments.length?{at:target.other.length,drop:0,add:attachments}:undefined
    }))return;
    setToast('Added '+merged.length+' block files and '+attachments.length+' text files.');
  };
  const closeFile=()=>{if(editProject({kind:'remove',index:active}))remember();};
  const rename=(value:string)=>{editProject({kind:'rename',index:active,value});};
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
    try{applyFile({kind:'function',definition:fn});return null;}
    catch(error){return error instanceof Error?error.message:String(error);}
  };
  const sample = (index = 0) => {
    if(!tryFile({kind:'sample',program:sampleProgram(index)}))return;
    remember();
    setTab('blocks');
  };

  const select = (id: PanelId) => setView((v) => (v === id ? null : id));
  const sheet = (id: PanelId) => { setView((v) => (v === id ? null : id)); };

  const installFiles=async (files:{text:string;name:string}[],editing=false)=>{
    if(!files.length)return;
    const result=await install(files);
    if(editing){
      setEditorErr(result.errors);
      if(result.installed.length)setEditor(null);
    }
    if((!editing&&result.errors.length)||result.warnings.length)
      setReport({title:result.errors.length?'Language installation failed':'Language pack notes',
        errors:result.errors,warnings:result.warnings});
    const last=result.installed[result.installed.length-1];
    if(!last)return;
    const latest=pendingTarget.current;
    if(latest.projectEpoch===projectEpoch&&latest.lang.id===lang.id&&latest.saved===saved)
      switchLanguage(last.id);
    setToast('Installed '+result.installed.map(p=>p.name).join(', '));
  };
  const applyJson=(text:string)=>installFiles([{text,name:'Language JSON'}],true);
  const loadPack=async()=>installFiles(await pickText('.json',true));
  const dropFiles=async(files:FileList)=>{
    try{
      const selected=[...files].filter(f=>/\.json$/i.test(f.name));
      await installFiles(await Promise.all(selected.map(async f=>({name:f.name,text:await f.text()}))));
    }catch(error){setToast(String(error));}
  };
  const [slot,setSlot]=useState(draftSlot);
  const [support,setSupport]=useState(false);
  const [windowDrafts,setWindowDrafts]=useState<DraftSummary[]>();
  const [storageError, setStorageError] = useState(false);
  const [historySkipped,setHistorySkipped]=useState(false);
  const current = useMemo(() => ({ name: projectName, language: lang.id, mode, active, files: saved, other }),
    [projectName, lang.id, mode, active, saved, other]);
  useEffect(() => {
    if (!ready||missingPack) return;
    let alive = true;
    const owner=draftOwner();
    const persist = () => {
      void saveDraft({...current,journal:projectHistory.snapshot(current),histories:commands.histories(),editors:editors.snapshot(),regions:editors.regionSnapshot()},owner).then(() => {
        if(alive){setStorageError(false);setHistorySkipped(owner.historySkipped);setSlot(owner.slot);}
      },
        () => { if (alive) setStorageError(true); });
    };
    const stop=scheduleDraftWrites(editors,persist);
    return () => { alive=false;stop(); };
  }, [current, ready,editors,missingPack]);
  const snapshot = useMemo(() => snapshotOf(current), [current]);
  const [clean, markClean] = useState<string[]>([]);
  const dirty = editorCount>0||!sameSnapshot(snapshot,clean);
  const markLoaded = (data: Draft) => markClean(snapshotOf(data));
  const [confirmNew,setConfirmNew]=useState(false);
  const newProject = () => {
    if(!rememberWorkspace()){setConfirmNew(false);return;}
    forgetDisk();
    const fresh:Draft={name:'my-project',language:lang.id,mode,files:[{name:'main',program:[]}],active:0,other:[]};
    pendingImport.current?.abort();
    projectHistory.clear(); commands.resetHistory(); setEditors(new EditorDrafts());
    reset();setFocus(undefined);setSimInput('');setFolderCatalog({});setOther([]);
    setProjectEpoch(n=>n+1);setConfirmNew(false);
    nameProject(fresh.name);show(fresh.files,0);markLoaded(fresh);
  };
  const requestNew=()=>setConfirmNew(true);
  const sources = useMemo(() => {
    if (view !== 'native') return [];
    try { return sourceTree(saved, other); } catch { return []; }
  }, [saved, other, view]);
  const projectJson = () => JSON.stringify({ format: 'graft-1', name: projectName, language: lang.id, mode, files: saved, active, other });
  const projectEntries = (): ProjectEntry[] => {
    const entries: ProjectEntry[] = [['project.json', projectJson()]];
    for (const o of built()) entries.push([o.name, o.lines.map(l => l.text).join('\n')]);
    for (const f of sourceTree(saved, other)) entries.push(['sources/' + f.path, f.text,f.encoding]);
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
      link.href = URL.createObjectURL(projectZip(archiveEntries(projectEntries())));
      link.download = (projectName.replace(/[^\w.-]/g, '_') || 'project') + '.zip';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (e) { setToast(String(e)); }
  };
  const saveFolder = async () => {
    if(!ready||missingPack)return;
    const now = snapshot;
    try {
      const path=await disk.save(root,projectName,revision=>workspace.save(root,projectName,projectEntries(),revision));
      if(!path)return;
      setDiskError('');
      markClean(now); setToast(editors.size()?'Saved blocks. Unapplied code remains in local drafts.':`Saved ${path}`);
    } catch (e) {
      setDiskError(String(e));setToast(String(e));
      if(isTauri())setView('projects');
    }
  };
  const [viewing, setViewing] = useState<number | null>(null);
  const saveSource = (text: string) => {
    const paths = [...other.map(f => f.path), ...saved.flatMap(f => f.original ? [f.original.path] : [])];
    const root = paths[0]?.split('/')[0] + '/';
    const prefix = paths.length && paths.every(path => path.startsWith(root)) ? root : '';
    const taken = new Set(paths.map(path => path.toLowerCase()));
    let path = prefix + 'source.' + lang.fileExtension;
    for (let i = 2; taken.has(path.toLowerCase()); i++) path = prefix + 'source' + i + '.' + lang.fileExtension;
    if(!editProject({kind:'attachment',attachments:{at:other.length,drop:0,
      add:[{path,text,reason:'Independent source file. Changes here leave blocks unchanged.'}]}},true))return false;
    setViewing(other.length);
    return true;
  };
  const workspaceRef=useRef({current,root,projectEpoch});
  workspaceRef.current={current,root,projectEpoch};
  const canReplaceWorkspace=()=>{
    const latest=workspaceRef.current;
    if(latest.projectEpoch===projectEpoch&&latest.current===current&&latest.root===root)return true;
    setToast('The workspace changed while opening files. Your edits were kept. Open the files again.');
    return false;
  };
  const pendingImport = useRef<AbortController|null>(null);
  const [importStatus,setImportStatus]=useState('');
  /** Loads source files from any project. The originals are only read. */
  const loadSources = async (picked: { path: string; text: string }[]) => {
    if (!picked.length||!canReplaceWorkspace()) return;
    if (picked.length === 1 && picked[0].path.endsWith('/project.json')) {
      try {
        const json = JSON.parse(picked[0].text);
        if (json?.format === 'graft-1' || Array.isArray(json?.files) && json.files[0]?.program) {
          return loadProject(picked[0].text, picked[0].path);
        }
      } catch { /* regular text file */ }
    }
    pendingImport.current?.abort();
    const request=new AbortController();
    pendingImport.current=request;
    const unsubscribe=editors.subscribe(()=>{
      if(request.signal.aborted)return;
      request.abort();
      setToast('Import stopped because the editor changed. Your draft was kept.');
    });
    setImportStatus('Reading '+picked.length+' files');
    let got;
    try {
      got=await importBackground(picked,langs,undefined,request.signal,n=>setImportStatus('Converted '+n+' / '+picked.length));
      if (request.signal.aborted) return;
    } catch(error){
      if(!request.signal.aborted)throw error;
      return;
    } finally {
      unsubscribe();
      if (pendingImport.current===request) { pendingImport.current=null; setImportStatus(''); }
    }
    if (!got||pendingImport.current||request.signal.aborted||!canReplaceWorkspace()) return;
    if(!rememberWorkspace())return;
    forgetDisk();reset();setSimInput('');setFolderCatalog({});
    projectHistory.clear();commands.resetHistory();setEditors(new EditorDrafts());
    setProjectEpoch(n=>n+1);setOther(got.other);setViewing(null);
    const folder = picked[0].path.includes('/') ? picked[0].path.split('/')[0] : got.files[0]?.name ?? 'imported';
    nameProject(`${folder.replace(/[^A-Za-z0-9_-]/g, '-')}-graft`);
    if (got.files.length) { setLangId(got.language); show(got.files, got.active); }
    else { setLangId(got.language); show([{ name: 'main', program: [] }], 0); }
    setView('files');
    if(!got.files.length&&got.other.length&&isDataset(got.other[0].path)){
      setViewing(0);setTab('code');if(display==='blocks')setDisplay('split');
    }
    setToast(`Converted ${got.files.length} of ${picked.length} files to blocks${got.other.length ? '; the rest are text files in the Explorer' : ''}`);
    return true;
  };
  const openAnyFolder = async () => {
    try {
      let names:Record<string,string[]>={};
      const picked=await openFolder((path,size)=>readable(path,size,suffixes)&&!/(^|\/)site-packages\//.test(path),value=>{names=value;});
      if(picked.length&&await loadSources(picked))setFolderCatalog(names);
    }
    catch (error) { setToast(String(error)); }
  };
  const openProject = async () => {
    const picked = await pickText(['.json','.csv','.tsv','.arff', ...Array.from(suffixes.keys(), x => '.' + x)].join(','), true);
    if (picked.length === 1 && picked[0].name.endsWith('.json')) loadProject(picked[0].text, picked[0].name);
    else await loadSources(picked.map((f) => ({ path: f.name, text: f.text, encoding:f.encoding }))).catch(e=>setToast(String(e)));
  };
  const loadProject = (text: string, source: string, opened?:OpenedProject) => {
    try {
      if(!canReplaceWorkspace())return false;
      const data=prepareWorkspace(text,current,langs.map(l=>l.id),opened?source:undefined);
      const baseline=snapshotOf(data);
      if(!rememberWorkspace())return false;
      pendingImport.current?.abort();
      projectHistory.clear(); commands.resetHistory(); setEditors(new EditorDrafts());
      disk.reset(opened?{root,name:source,revision:opened.revision}:undefined);
      setDiskError(opened?.conflict??'');
      if(opened?.recovery)setToast(opened.recovery);
      setProjectEpoch(n=>n+1);
      reset();setFolderCatalog({});setSimInput('');
      setLangId(data.language);setMode(data.mode);nameProject(data.name);
      setOther(data.other);show(data.files,data.active);markClean(baseline);
      return true;
    } catch (e) { setToast(`Could not open ${source}: ${e instanceof Error ? e.message : 'invalid file'}`); }
  };
  const saveRef = useRef(saveFolder); saveRef.current = saveFolder;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveRef.current(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const exportPack = async () => { const path = await saveText(`${lang.id}.json`, JSON.stringify(lang, null, 2)); setToast(path ? `Saved ${path}` : `Exported ${lang.id}.json`); };
  const removePack=async()=>{
    if(bundles.some(b=>b.id===lang.id)){setToast('Switch languages, then use Extension catalog.');return;}
    try{
      await remove(lang.id);
      if(!isBuiltin(lang.id)&&pendingTarget.current.projectEpoch===projectEpoch&&pendingTarget.current.lang.id===lang.id)
        setLangId('python');
      setToast(lang.name+(isBuiltin(lang.id)?' restored to the built-in version':' removed'));
    }catch(error){setToast(String(error));}
  };

  const discoverApi = async () => {
    try {
      const [file]=await pickText(apiFiles[lang.id],false);
      if (!file) return;
      const {libraryApi,extendPack}=await import('./languages/sdk');
      if(pendingTarget.current.lang!==lang)return;
      const extension=libraryApi(lang.id,file.name,file.text);
      setEditorErr([]); setEditor(JSON.stringify(extendPack(lang,extension),null,2));
      setToast('Review '+extension.blocks.length+' API blocks before applying the pack. The module must be importable at runtime.');
    } catch(e) {setToast(String(e));}
  };
  const [preview,setPreview]=useState<{plan:ReturnType<typeof reviewSource>;files:typeof saved;attachments:typeof other;output:typeof lines;index:number}|null>(null);
  const [scratch,setScratch] = useState(false);
  const inspectSource=async(dataset=false)=>{
    try{
      const file=await chooseSource(dataset?'.csv,.tsv,.arff':'');
      if(file&&dataset&&!isDataset(file.name))throw Error('Choose a CSV, TSV or ARFF dataset.');
      if(!file)return;
      if(!validPath(file.name))throw Error('This filename cannot be saved in a Graft project.');
      const target=importTarget();
      if(!target)return;
      const paths=[...target.saved.map(f=>f.original?.path),...target.other.map(f=>f.path)];
      const existing=paths.filter((p):p is string=>!!p);
      const root=existing[0]?.split('/')[0]+'/';
      const path=isDataset(file.name)&&existing.length&&existing.every(p=>p.startsWith(root))?root+file.name:file.name;
      if(paths.some(p=>p?.toLowerCase()===path.toLowerCase()))throw Error('A source with this filename is already in the project.');
      if(!target.editProject({kind:'attachment',attachments:{at:target.other.length,drop:0,
        add:[{path,text:file.text,encoding:file.encoding,reason:isDataset(path)?'Dataset':'Imported as '+(file.encoding??'UTF-8')+' source'}]}}))return;
      setViewing(target.other.length);setView('files');setTab('code');
      if(display==='blocks')setDisplay('split');
    }catch(e){setToast(String(e));}
  };
  const convertSource=(i:number)=>{
    const file=other[i];
    const pack=suffixes.get(file.path.split('.').pop()!.toLowerCase());
    if(!pack){setToast('Load a language pack for this extension first.');return;}
    const result=importProject([{path:file.path,text:file.text,encoding:file.encoding}],langs,pack);
    const converted=result?.files[0];
    if(!converted?.program.length){setToast(result?.other[0]?.reason??'No executable blocks found.');return;}
    const used=new Set(saved.map(s=>s.name.toLowerCase()));
    const base=converted.name;
    for(let n=2;used.has(converted.name.toLowerCase());n++)converted.name=base+'_'+n;
    if(!editProject({kind:'convert',blocks:{at:saved.length,drop:0,add:[converted]},
      attachments:{at:i,drop:1,add:[]},...languageChange(pack.id)}))return;
    remember();
    if(display==='code')setDisplay('split');
    setToast('Converted with '+pack.name+'. Original source retained.');
  };
  const openEditorDraft=(index:number)=>{
    const list=editors.snapshot();
    const attachment=editors.regionSnapshot()[index-list.length];
    if(attachment){
      setViewing(attachment.index);
      setTab('code');
      if(display==='blocks')setDisplay('split');
      return;
    }
    const item=list[index];
    if(!item||!saved[item.file])return;
    if(!langs.some(pack=>pack.id===item.language)){
      setToast('Install the '+item.language+' language pack to reopen this draft.');
      return;
    }
    if(active!==item.file)show(saved,item.file);
    if(lang.id!==item.language)switchLanguage(item.language);
    setShown(0);
    setViewing(null);
    setTab('code');
    if(display==='blocks')setDisplay('split');
  };
  const browseWindows=async()=>{
    try{setWindowDrafts(await listDrafts());}
    catch{setToast('Could not read local window drafts.');}
  };
  const openWindow=async(key:string)=>{
    await saveDraft({...current,journal:projectHistory.snapshot(current),histories:commands.histories(),editors:editors.snapshot(),regions:editors.regionSnapshot()});
    const project=await switchDraft(key);
    reopen({project,language:project.language,program:project.files[project.active].program,at:new Date().toLocaleString()});
    setSlot(key);
    setWindowDrafts(undefined);
  };
  const [guide,setGuide]=useState<GuidePage|null>(null);
  const openGuide=(page:GuidePage)=>{setPlaying(false);setGuide(page);};
  useEffect(()=>{
    const help=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.key!=='F1'||document.querySelector('dialog[open]'))return;
      e.preventDefault();setPlaying(false);setGuide('help');
    };
    window.addEventListener('keydown',help);
    return ()=>window.removeEventListener('keydown',help);
  },[]);
  const [tour,setTour]=useState(false);
  const startTour=()=>{setPlaying(false);setTour(true);};
  const [home,setHome]=useState<HomePage|null>(null);
  const openHome=(page:HomePage='Home')=>{setPlaying(false);setHome(page);};
  const actions:Record<HomeAction,()=>void>={
    workspace:startTour,tour:()=>openGuide('tour'),tutorial:()=>openGuide('tutorial'),help:()=>openGuide('help'),
    lessons:()=>{setFocusMode(false);setPlaying(false);setCourse(true);setView('learn');},
    create:requestNew,folder:openAnyFolder
  };
  const [studio,openStudio]=useState(false);
  const [timeline,openTimeline]=useState<'templates'|'timeline'|Point>();
  useEffect(()=>{
    const projectKey=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||(e.target instanceof Element&&e.target.closest('[data-record=true]'))||document.querySelector('dialog[open]')||!(e.metaKey||e.ctrlKey)||!e.altKey||e.key.toLowerCase()!=='z')return;
      e.preventDefault();
      if(projectHistory.peek(e.shiftKey)){reset();editProject(e.shiftKey?'redo':'undo');}
    };
    window.addEventListener('keydown',projectKey,true);
    return ()=>window.removeEventListener('keydown',projectKey,true);
  });
  const recentItems=recent.map(r=>({
    label:r.project?.name||'File snapshot',
    detail:(langs.find(l=>l.id===r.language)?.name??r.language)+' · '+r.at,
    icon:r.project?'projects' as const:'file' as const,onClick:()=>{setPlaying(false);openTimeline(r);}
  }));
  const trail=useFileTrail(saved,active,projectEpoch,i=>{reset();show(saved,i);});
  const [mirrorMode,mirror]=useState<'Memory'|'Output'|'Code'>('Output');
  const panel=useStudyPanel(()=>({title:mirrorMode+' · '+saved[active].name,
    text:mirrorMode==='Code'?lines.map(l=>l.text).join('\n'):
      mirrorMode==='Memory'?cur?.memory.variables.map(v=>v.scope+' / '+v.name+' = '+v.value).join('\n')||'Step to see simulated values.':
      cur?.output.join('\n')||'No output at this step.'}),[mirrorMode,cur,lines,active,saved[active].name]);
  useEffect(()=>{if(panel.error)setToast(panel.error);},[panel.error]);
  const menus: Menu[] = [
    ...(mobile?[{label:'Getting started',items:[
      {label:'Home dashboard',onClick:()=>openHome()},
      {label:'Tour the workspace',onClick:startTour},
      {label:'Connect your first blocks',onClick:actions.tour},
      {label:'Start tutorial',onClick:actions.tutorial},
      {label:'Feedback and updates',onClick:()=>setSupport(true)},
      {label:'Help',onClick:()=>openGuide('help')}
    ]}]:[]),
    { label: 'Scratch', items: [{label:'Import or export .sb3',icon:'download',onClick:() => setScratch(true)}] },
    { label: 'File', items: [
      { label:'Home dashboard',icon:'projects',onClick:()=>openHome() },
      { label: 'New workspace', icon: 'file', onClick: requestNew },
      {label:'Project templates',onClick:()=>{setPlaying(false);openTimeline('templates');}},
      {label:'Restore points',onClick:()=>{setPlaying(false);openTimeline('timeline');}},
      {label:'Build and terminal',onClick:()=>{setPlaying(false);openStudio(true);}},
      ...(projectHistory.peek()?[{label:'Undo project: '+projectHistory.peek()!.label,kbd:'Ctrl+Alt+Z',onClick:()=>editProject('undo')}]:[]),
      ...(projectHistory.peek(true)?[{label:'Redo project: '+projectHistory.peek(true)!.label,kbd:'Ctrl+Alt+Shift+Z',onClick:()=>editProject('redo')}]:[]),
      { label:'Window drafts', icon:'file', onClick:browseWindows }, ...SAMPLES.map((x, i) => ({ label: `Sample: ${x.title}`, icon: 'sparkle' as const, onClick: () => sample(i) })), { label:'Add any UTF-8 source file',icon:'upload',onClick:()=>inspectSource() }, {label:'Add dataset',icon:'upload',onClick:()=>inspectSource(true) }, { label: 'Open folderÃ¢â‚¬Â¦', icon: 'upload', onClick: openAnyFolder }, { label: 'Open project or filesÃ¢â‚¬Â¦', icon: 'upload', onClick: openProject }, { label: 'Load language packÃ¢â‚¬Â¦', icon: 'upload', onClick: loadPack },
      ...(saved[active].original ? [{label:'Review original source edits', onClick:()=>{
          try {
            const original=saved[active].original!;
            const originalLanguage=suffixes.get(original.path.split('.').pop()!.toLowerCase())??lang;
            const plan=reviewSource(original,saved[active].program,originalLanguage,lang,lines);
            setPreview({plan,files:saved,attachments:other,output:lines,index:active});
          } catch(e) {setToast(String(e));}
      }}] : []),
      ...(apiFiles[lang.id]?[{label:'Create API blocks from '+lang.name,onClick:discoverApi}]:[]),
      { label: 'Export language pack (JSON)', icon: 'download', onClick: exportPack },
      { label: 'Save project folder', icon: 'download', onClick: saveFolder }, { label: 'Export code', icon: 'download', onClick: async () => { for (const o of built()) await saveText(o.name, o.lines.map((l) => l.text).join('\n')); } },
      { label: 'Export project (ZIP)', icon: 'download', onClick: exportArchive },
      { label: 'Export project (JSON)', icon: 'download', onClick: () => saveText('project.json', projectJson()) } ] },
    { label:'Recent', separate:true, items:recentItems.length?recentItems:[{label:'No recent snapshots yet',disabled:true,onClick:()=>{}}] },
    { label:'Lab',items:modes.map(mode=>({label:mode,onClick:()=>{setPlaying(false);setLab(mode);}})) },
    { label: 'View', items: [
      { label:'Choose workspace mode',icon:'theme',onClick:()=>openHome('Workspace') },
      {label:'Command palette',kbd:keys.Palette,onClick:()=>{setPlaying(false);setNavigate('commands');}},
      {label:'Previous file',disabled:!trail.back,onClick:()=>trail.back?.()},
      {label:'Forward in file history',disabled:!trail.forward,onClick:()=>trail.forward?.()},
      {label:trail.pinned?'Unpin file':'Pin file',onClick:trail.toggle},
      { label:'Navigate project',kbd:keys.Search,onClick:()=>setNavigate(true) },
      {label:'Appearance',icon:'theme',onClick:()=>{setFocusMode(false);setView('theme');}},
      ...(!mobile?[{label:'Focus mode',kbd:keys.Focus,checked:focusMode,onClick:()=>setFocusMode(v=>!v)}]:[]),
      {label:'Restore last panel',disabled:!dock,onClick:()=>{setFocusMode(false);setView(dock);}},
      ...(!mobile?[{label:panel.active?'Close study mirror':'Open study mirror',onClick:panel.toggle}]:[]),
      { label: 'Swap blocks & code', icon: 'swap', kbd: keys.Swap, onClick: swap }, { label: 'Reset layout', icon: 'reset', onClick: () => {setGeometry(defaultGeometry);setFocusMode(false);setPrefs({...prefs,compact:false});} },
      { label: 'Side panel', icon: 'panel', checked: view !== null, onClick: () => {setFocusMode(false);setView(v=>v?null:'exec');} } ] },
    { label: 'Run', items: [{ label: 'Run', icon: 'play', kbd: keys.Run, onClick: play }, { label: 'Step', icon: 'step', kbd: keys.Step, onClick: step }, { label: 'Step back', icon: 'stepBack', onClick: back },
      { label: 'Pause', icon: 'pause', onClick: () => setPlaying(false) }, { label: 'Reset', icon: 'reset', kbd: keys.Reset, onClick: reset }] },
    ...(!mobile?[{label:'Help',items:[
      {label:'Home dashboard',onClick:()=>openHome()},
      {label:'Tour the workspace',onClick:startTour},
      {label:'Connect your first blocks',onClick:actions.tour},
      {label:'Start tutorial',onClick:actions.tutorial},
      {label:'Feedback and updates',onClick:()=>setSupport(true)},
      {label:'Search help',kbd:'F1',onClick:()=>openGuide('help')},
      {label:'Guided lessons',onClick:actions.lessons}
    ]}]:[]),
  ];

  const practice=(program:Stmt[])=>{
    const names=new Set(saved.map(f=>f.name.toLowerCase()));
    let i=1;
    while(names.has('practice_'+i))i++;
    if(!insertFile({name:'practice_'+i,program:structuredClone(program),hasMain:requiresStart(lang.id)})){
      setToast('Could not add the practice file.');
      return;
    }
    setLab(null);reset();setDisplay('split');setTab('blocks');setView(null);
  };
  const side: Record<PanelId, React.ReactNode> = {
    exec: <><ExecutionVisualizer steps={steps} idx={idx} speed={speed} onSpeed={setSpeed} onSeek={seek} />
      {replay.controls}
      <TraceTools steps={steps} idx={idx} seek={seek} />
      <DebugExtras mem={cur?.memory} input={simInput} onInput={setSimInput} /> </>,
    native: requiresStart(lang.id)&&!saved[entry].hasMain ? <button onClick={()=>{if(active!==entry)show(saved,entry);startDialog.current?.showModal();}}>Choose start point</button> : <><p className="hint">Build entry &middot; {saved[entry].name}</p><RunnerPanel original={saved[entry].original?.path} sources={sources} extra={extra} stdin={simInput} onStdin={setSimInput} key={lang.id} langId={lang.id} entry={nativeFiles[0].name} lines={nativeFiles[0].lines} expected={entry !== active || execution.error || steps.length>=400 || steps.some(s=>/Skipped |not simulated|Native Run/.test(s.label)) ? undefined : (steps[steps.length - 1]?.output ?? []).join('\n')} onError={(id) => { reset(); if (entry !== active) show(saved, entry); setFocus(id); }} /></>,
    projects: <><div className="form entry-settings">
      <label>Build and run from
        <select value={saved.findIndex(f => f.entry)} onChange={e => {
          const target = Number(e.target.value);
          editProject({kind:'entry',index:target});
        }}>
          <option value={-1}>{requiresStart(lang.id)?'Automatic':'Current file'}</option>
          {saved.map((f, i) => <option key={i} value={i}>{f.name}</option>)}
        </select>
      </label>
      {requiresStart(lang.id)&&!saved.some(file=>file.entry)&&
        <p className="hint" role="status">{saved[entry].hasMain
          ? 'Automatic build target · '+saved[entry].name
          : saved.some(file=>file.hasMain)
            ? 'Several files define main. Select a build target or open one of those files.'
            : 'No main function found. Choose a start point in Native Run.'}</p>}
      <p className="hint">The editor and simulator follow the open file. Native Run and exports use this entry.</p>
      <button className="btn" onClick={exportArchive}>Export project ZIP</button>
      <button className="btn" onClick={async()=>{
        try {
          const copy=await workspace.previous(root,projectName);
          await saveText(projectName+'-previous.json',copy);
          setToast('Previous save exported. Open the JSON to inspect it.');
        } catch(e) { setToast(String(e)); }
      }}>Export previous desktop save</button>
    </div><ProjectPanel dirty={dirty} onNew={requestNew} root={root} onRoot={changeRoot} name={projectName} onName={renameProject} onSave={saveFolder} error={diskError} onOpen={(opened,name) => loadProject(opened.json,name,opened)} /></>,
    files: <><FileExplorer packages={packages} refreshPackages={refreshPackages} cached={lang.id==='rust'} project={projectName} files={saved} active={active} outputs={outputs} shown={shown} onOpen={(i) => { if (i !== active) show(saved, i); else setTab('blocks'); }}
      onAdd={addNamed} onDelete={closeFile} onFunction={goToFunction} onOutput={(i) => { setViewing(null); setShown(i); setTab('code'); if (display === 'blocks') setDisplay('split'); }} other={other} onOther={(i) => { setViewing(i); setTab('code'); if (display === 'blocks') setDisplay('split'); }} onOpenFolder={openAnyFolder}
      onAddModule={addModule} onAddFiles={addExisting} onAddLibrary={addLibrary} onRemoveLibrary={(n) => setLibs(libsOf().filter((x) => x !== n))} />
      <div className="form build-settings">
        <label>Function linking<select value={mode} onChange={e => { editProject({kind:'mode',value:e.target.value as ImportMode}); }}>
          <option value="import">Import functions</option><option value="copy">Copy definitions</option></select></label>
        <label>Libraries<input placeholder="math, numpy as np" value={files[active].libs ?? ''} onChange={e => {
          editProject({kind:'libraries',index:active,value:e.target.value});
        }}/></label>
      </div></>,
    udf: <UdfPanel api={udfs} onUse={useFunction} />,
    tasks: <ChallengePanel key={lang.id} language={lang.id} problem={execution.error||incomplete(steps)} looped={hasLoop} output={(steps[steps.length - 1]?.output ?? []).join('\n')} />,
    mem: <><History steps={steps} index={idx} seek={i=>{setPlaying(false);seek(i);}}/>
      <MemoryVisualizer mem={cur?.memory} prev={steps[idx - 1]?.memory} /></>,
    console: <>{cur?.plot&&<VectorPlot values={cur.plot}/>}<pre className="console">{(cur?.output ?? []).join('\n') || 'Output appears here when your program prints.'}</pre></>,
    learn: <>
      <div className="learning-links"><button onClick={()=>openGuide('tutorial')}>First program</button><button onClick={()=>openGuide('help')}>Help</button></div>
      <div className="learn-switch" role="group" aria-label="Learning mode">
        <button aria-pressed={!course} onClick={()=>setCourse(false)}>My program</button>
        <button aria-pressed={course} onClick={()=>{setPlaying(false);setCourse(true);}}>Lessons</button>
      </div>
      {course?<Course key={lang.id} lang={lang} packs={langs} practice={practice}/>:<>
      <button className="btn"  onClick={()=>{setPlaying(false);setLab('Block guide');}}>{lang.name} block guide</button><Coach key={active + '-' + load.n} steps={steps} index={idx} onSeek={seek} onView={setView} onSample={sample}
      complexity={cx.time} explanation={ex.items.find(x => x.id === (cur?.blockId??focus))?.text}/>
      <details className="walkthrough"><summary>Full walkthrough</summary><LearnPanel items={ex.items} concepts={ex.concepts} active={cur?.blockId} label={cur?.label} onFocus={setFocus} /></details></>}</>,
    quality: <QualityPanel q={q} onFocus={setFocus} />,
    bigo: <ComplexityPanel open={()=>{setPlaying(false);setLab('Experiments');}} c={cx} steps={steps.length} />,
    lang: <div className="list">
      <ExtensionCatalog active={lang.id} bundles={bundles} install={install} remove={remove} isUser={isUser}/>
      {langs.map((l) => <button key={l.id} className={`item ${l.id === lang.id ? 'on' : ''}`} onClick={() => switchLanguage(l.id)}>{l.name}<small>.{l.fileExtension}</small>{isUser(l.id) && <em className="tag">{isBuiltin(l.id) ? 'edited' : 'pack'}</em>}</button>)}
      <div className="packinfo">
        <b>{lang.name} <small>v{lang.version}</small></b>
        <p>{({'tree-sitter':'Tree-sitter syntax checking',compiler:'Compiler syntax checking',parser:'Language parser',structural:'Structural syntax checks',templates:'Template parser only',unavailable:'Grammar unavailable Ã‚Â· template fallback'})[grammarKind(lang)]} &middot; {lang.modules ? 'Module imports' : 'Copy definitions only'}</p>
        {lang.description && <p>{lang.description}</p>}
        <PackBrowser key={lang.id} pack={lang}/>
        <BlockDesigner key={lang.id} pack={lang} review={pack=>{setEditorErr([]);setEditor(JSON.stringify(pack,null,2));}}/>
        {apiFiles[lang.id] && <button className="item link" onClick={discoverApi}>Create API blocks from {lang.name}</button>}
        {isUser(lang.id)&&!bundles.some(b=>b.id===lang.id) && <button className="item link" onClick={removePack}><Icon d={ICONS.reset} size={16} />{isBuiltin(lang.id) ? 'Restore built-in version' : 'Remove this pack'}</button>}
      </div>
      <button className="item link" onClick={() => { setEditorErr([]); setEditor(JSON.stringify(lang, null, 2)); }}><Icon d={ICONS.code} size={16} />Edit language JSONÃ¢â‚¬Â¦</button>
      <button className="item link" onClick={loadPack}><Icon d={ICONS.upload} size={16} />Load language packÃ¢â‚¬Â¦</button>
      <button className="item link" onClick={exportPack}><Icon d={ICONS.download} size={16} />Export this packÃ¢â‚¬Â¦</button>
      <p className="hint">Drop .json packs anywhere on the window.{folder ? ` Desktop packs are stored in ${folder}.` : ''}</p>
      {problems.map((x) => <p key={x} className="err small">{x}</p>)}</div>,
    theme: <><StudySettings settings={settings} set={changeControls}
      study={()=>{setView(null);setFocusMode(!mobile);}}
      restore={()=>{setGeometry(defaultGeometry);setFocusMode(false);setView(dock);}}/>
      {!mobile&&<section className="study-options">
        <label>Pop-out content<select value={mirrorMode} onChange={e=>mirror(e.target.value as typeof mirrorMode)}>
          <option>Output</option><option>Memory</option><option>Code</option></select></label>
        <button className="btn" onClick={panel.toggle}>{panel.active?'Close pop-out':'Open desktop pop-out'}</button>
      </section>}
      <button className="btn" onClick={()=>openHome('Workspace')}>Workspace · {geometry.experience?.mode??'Custom'}</button><Appearance value={prefs} change={setPrefs}/></>,
  };

  const startAt=(index:number,name?:string)=>{
    if(index===active&&!saved[index].hasMain){
      try{applyFile({kind:'start',call:name});}
      catch(error){setStartError(error instanceof Error?error.message:String(error));return;}
    }else{
      reset();
      if(index===active)editProject({kind:'entry',index});
      else{
        if(!saved[index]?.hasMain){setStartError('This file no longer has a main function.');return;}
        const chosen=chooseEntry(saved,index);
        if(editProject({kind:'entry',index})===false)return;
        show(chosen,index);
      }
    }
    startDialog.current?.close();
  };
  const atEnd = idx >= steps.length - 1;
  const nav: { id: string; icon: keyof typeof ICONS; label: string; on: boolean; go: () => void }[] = [
    { id: 'blocks', icon: 'blocks', label: 'Blocks', on: !view && tab === 'blocks', go: () => {setView(null);setTab('blocks');} },
    { id: 'code', icon: 'code', label: 'Code', on: !view && tab === 'code', go: () => {setView(null);setTab('code');} },
    { id: 'exec', icon: 'exec', label: 'Debug', on: view === 'exec', go: () => sheet('exec') },
    { id: 'console', icon: 'console', label: 'Output', on: view === 'console', go: () => sheet('console') },
    { id: 'more', icon: 'more', label: 'More', on: view !== null && view !== 'exec' && view !== 'console', go: () => setView((v) => (v && v !== 'exec' && v !== 'console' ? null : 'learn')) },
  ];

  if(missingPack)return <main className="missing-pack">
    <h2>Restore the {langId} language pack</h2>
    <p>Project editing and autosave are paused. Enable the missing language or install its original pack to continue.</p>
    <ExtensionCatalog active="" bundles={bundles} install={install} remove={remove} isUser={isUser}/>
    <label>Restore a legacy pack<input type="file" accept=".json" onChange={async e=>{
      const file=e.target.files?.[0];if(!file)return;
      try{
        if(file.size>2097152)throw Error('Maximum file size is 2 MiB.');
        const text=await file.text(),value=JSON.parse(text);
        if(value?.sdk||value?.id!==langId)throw Error('Choose the missing legacy pack or review a bundle in the catalog.');
        const response=await install([{name:file.name,text}]);
        recoveryStatus(response.errors.join(' '));
      }catch(error){recoveryStatus(String(error));}
    }}/></label>
    <button className="btn" onClick={()=>void saveText('graft-recovery.json',JSON.stringify(draft?.language===langId?draft:{...current,language:langId}))}>Export recovery copy</button>
    {(!draft&&!program.length&&!other.length)&&<button className="btn" onClick={()=>setLangId('python')}>Open an empty Python workspace</button>}
    <p role="status">{recoveryNote||problems.join(' ')}</p>
  </main>;
  return (
    <div className="app" data-experience={geometry.experience?.mode} data-compact={prefs.compact} data-focus={!mobile&&focusMode} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void dropFiles(e.dataTransfer.files); } }}>
      <svg aria-hidden="true" width="0" height="0" style={{position:'absolute'}}><defs>
        <filter id="graft-ocean"><feColorMatrix type="matrix" values=".60 .36 .04 0 0 .28 .54 .18 0 0 .05 .22 .73 0 0 0 0 0 1 0"/></filter>
        <filter id="graft-sunset"><feColorMatrix type="matrix" values=".72 .18 .10 0 0 .28 .62 .10 0 0 .1 .24 .66 0 0 0 0 0 1 0"/></filter>
      </defs></svg>
      <div className="titlebar">
        <div className="masthead" data-tauri-drag-region>
          {hasWindowControls && isMac && <WindowControls />}
          <MenuBar menus={menus} compact={mobile} home={()=>openHome()} />
          {!mobile && <>
            <span className="spacer" data-tauri-drag-region/>
            <button className="find-project" onClick={()=>setNavigate(true)} aria-label="Search project files" title={"Search project ("+keys.Search+")"}>
              <Icon d={ICONS.findProject} size={15}/> Search project <kbd>{keys.Search}</kbd>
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
          <input aria-label="Project name" title="Project name" value={projectName} onChange={e => renameProject(e.target.value)} />
          {dirty && <i title="Unsaved project changes" />}
        </div>}
        <span className="spacer" data-tauri-drag-region />
        {!mobile && <div className="display-picker" role="group" aria-label="Editor layout">
          {(['blocks', 'split', 'code'] as const).map(choice => <button key={choice} aria-pressed={display === choice}
            onClick={() => setDisplay(choice)}><Icon d={ICONS[choice]} size={15}/>{choice.charAt(0).toUpperCase() + choice.slice(1)}</button>)}
        </div>}
        <span className="spacer" data-tauri-drag-region />
        {mobile && <span className="stepcount">{steps.length ? `${Math.max(idx + 1, 0)}/${steps.length}` : ''}</span>}
        {visibleControl('Language')&&<select className="language-choice" aria-label="Programming language" value={lang.id} onChange={e => switchLanguage(e.target.value)}>
          {langs.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>}
        <div className="runbar">
          {visibleControl('Back')&&<button title="Step back" aria-label="Step back" onClick={back} disabled={idx < 0}><Icon d={ICONS.stepBack} size={16} /></button>}
          {playing ? <button title={'Pause ('+keys.Run+')'} aria-label="Pause" onClick={() => setPlaying(false)}><Icon d={ICONS.pause} size={16} /></button>
            : <button className="go" title={'Run ('+keys.Run+')'} aria-label="Run" onClick={play} disabled={!steps.length&&!needsStart}><Icon d={ICONS.play} size={16} /><span className="hide-sm">{needsStart?'Choose start':'Run'}</span></button>}
          {visibleControl('Step')&&<button title={'Step ('+keys.Step+')'} aria-label="Step" onClick={step} disabled={atEnd&&!needsStart}><Icon d={ICONS.step} size={16} /><span className="hide-sm">Next line</span></button>}
          {visibleControl('Reset')&&<button title={'Reset ('+keys.Reset+')'} aria-label="Reset" onClick={reset} disabled={idx < 0 && !playing}><Icon d={ICONS.reset} size={16} /></button>}
        </div>
      </div></div>
      {mobile&&settings.floating&&!view&&<div className="study-float" role="group" aria-label="Mobile playback">
        <button onClick={()=>playing?setPlaying(false):play()} disabled={!steps.length&&!needsStart}>{playing?'Pause':'Run'}</button>
        <button disabled={atEnd&&!needsStart} onClick={step}>Step</button>
        <button aria-label="More controls" onClick={()=>setNavigate('commands')}>•••</button>
      </div>}
      {tour&&<WorkspaceTour close={()=>setTour(false)} practice={()=>{setTour(false);openGuide('tour');}}/>}
      {geometry.experience?.mode==='Beginner'&&(execution.error||!program.length)?
        <BeginnerHint language={lang.id} key={projectEpoch+'/'+active} error={execution.error} empty={!program.length}
          help={actions.help} practice={actions.tour} examples={()=>openHome('Examples')}/>:
        <StartHere open={openGuide} home={()=>openHome()}/>}
      {home&&<Dashboard language={lang} initial={home} current={geometry.experience?.mode} project={projectName} recent={recentItems}
        close={()=>setHome(null)} action={id=>actions[id]()}
        example={i=>{
          const example=sampleProgram(i);
          if(!example.length){setToast('This example could not be loaded.');return;}
          setViewing(null);practice(example);
        }}
        apply={mode=>{
          const next=chooseExperience(geometry,mode);
          setGeometry(next);setFocusMode(false);setView(!mobile&&mode==='Beginner'?'console':null);
          setTab(next.display==='code'?'code':'blocks');
          setToast(mode?mode+' workspace selected':'Original layout restored');
        }}/>}
      {guide&&<LearningGuide initial={guide} searchText={helpSearch} close={()=>{setHelpSearch("");setGuide(null);}} practice={program=>{
        const prefix=crypto.randomUUID();
        walkStmts(program,s=>{s.id=prefix+'-'+s.id;});
        setViewing(null);practice(program);
      }} action={a=>{
        setFocusMode(false);
        if(a==='guide'){setLab('Block guide');return;}
        if(a==='lessons')setCourse(true);
        setView(({lessons:'learn',step:'exec',output:'console',memory:'mem',files:'files',projects:'projects'} as const)[a]);
      }}/>}
      <div className="shell">
        {!mobile && <ActivityBar order={layout.dock} active={view} titles={TITLES} onSelect={select} />}
        {!mobile && view && <aside aria-label={TITLES[view]} className="sidebar" style={{flexBasis:"min("+geometry.width+"px,42vw)"}}><div className="sidehead"><Icon d={ICONS[view]} size={14} />{TITLES[view]}<span className="spacer" />
          <button aria-label="Close panel" title="Close panel" onClick={() => setView(null)}><Icon d={ICONS.close} size={14} /></button></div><div className="sidebody">{side[view]}</div>
          <SidebarDivider width={geometry.width} resize={width=>setGeometry(g=>({...g,width}))}/></aside>}
        <div className="editor" role="main" aria-label="Workspace">
          <SplitView swapped={layout.swapped} split={layout.split} onSplit={split=>setGeometry(g=>({...g,split}))} single={mobile ? tab : display === 'split' ? null : display}
            blocks={<div className="col"><div className="tabstrip codebar"><b className="pane-label">Blocks</b><button className="ibtn" title="Previous file" aria-label="Previous file" disabled={!trail.back} onClick={trail.back}>&larr;</button>
              <button className="ibtn" title="Forward in file history" aria-label="Forward in file history" disabled={!trail.forward} onClick={trail.forward}>&rarr;</button>
              <button className="ibtn" aria-pressed={trail.pinned} onClick={trail.toggle}>{trail.pinned?'Unpin':'Pin'}</button>
              {trail.tabs.map(i=>{const f=saved[i];return (i === active
              ? <span key={i} className="tab"><input aria-label="File name" value={f.name} size={Math.max(f.name.length, 4)} onChange={(e) => rename(e.target.value)} style={{ background: 'transparent', border: 0, color: 'inherit', font: 'inherit' }} />{saved.length > 1 && <button className="ibtn" title="Delete file (kept in Recent)" onClick={closeFile}>Ãƒâ€”</button>}</span>
              : <button key={i} className="ibtn" onClick={() => show(saved, i)}>{f.name}</button>);})}<button className="ibtn" title="New file" onClick={addFile}>+</button><span className="spacer" />{editorCount>0&&<select className="output-choice" aria-label="Local code drafts" value=""
                title="Unapplied code is local to this device" onChange={e=>openEditorDraft(Number(e.target.value))}>
                <option value="" disabled>{editorCount} local draft{editorCount===1?'':'s'}</option>
                {editors.snapshot().map((entry,index)=><option key={entry.file+'/'+entry.language} value={index}>
                  {saved[entry.file]?.name} / {entry.language}
                </option>)}
                {editors.regionSnapshot().map((entry,index)=><option key={'region/'+entry.index} value={editors.codeCount()+index}>
                  {entry.path} / source block
                </option>)}
              </select>}{slot!=='current'&&<button className="ibtn" title="Another window saved first. This workspace has a separate local draft." onClick={browseWindows}>Window copy</button>}{storageError?<span role="alert">Autosave unavailable</span>:historySkipped&&
                <span role="status">Draft saved without undo history. Local storage is full.</span>}
              <button className="ibtn" title="Open learning guide" onClick={() => select('learn')}><Icon d={ICONS.learn} size={16} /><span>Learn</span></button></div>
              <div className="fill">{ready ? <BlocklyPane viewKey={JSON.stringify([projectName,saved[active].original?.path??saved[active].name])} beginner={geometry.experience?.mode==='Beginner'} onPickBlock={id=>pickStatement(id)} onClear={()=>tryFile({kind:'clear'})} fileIndex={active} commands={commands} focusRequest={focusRequest} packages={packages} addPackage={name=>{const error=addLibrary(name);setToast(error??'Added '+name+' to '+saved[active].name);}} library={graph} lang={lang} packs={langs} blockScale={prefs.blockScale} themeId={theme.id} dark={theme.dark} activeId={cur?.blockId ?? focus} load={load} onProgram={setProgram} /> : <p className="hint">Loading languages...</p>}</div></div>}
            code={<div className="col">
              {(viewing !== null || output !== outputs[0]) && <div className="tabstrip"><button onClick={() => { setViewing(null); setShown(0); }}>&larr; Editor</button>
                <b>{viewing !== null ? other[viewing]?.path : output.name}</b></div>}
              <div className="fill">{viewing !== null && other[viewing] ? <div className="col"><p className="hint">{other[viewing].path}: {other[viewing].reason} <button className="btn" onClick={() => setViewing(null)}>Close</button></p><SourceRegions key={projectEpoch+'/'+viewing+'/'+other[viewing].path}
                  recovered={editors.region(viewing)} onDraft={(region,text,caret)=>editors.editRegion(viewing,other[viewing],region,text,caret)} file={other[viewing]} convert={()=>convertSource(viewing)}
                  save={(text,typing)=>editProject({kind:'source',at:viewing,path:other[viewing].path,
                    expected:other[viewing].text,value:text,typing})!==false} /></div> : output === outputs[0] ? <CodeView definitionIndex={definitionIndex} onDefinition={(target)=>{
                    if(!saved[target.file])return;
                    if(active!==target.file)show(saved,target.file);
                    reset();setViewing(null);setShown(0);setPickedLine(undefined);
                    if(display==='code')setDisplay('split');
                    setTab('blocks');setFocus(target.block);requestFocus(n=>n+1);
                  }} onPickLine={i=>pickStatement(lineOwners[i],i)} recovered={editors.get(active,lang.id)}
                  onDraftChange={(text,caret)=>editors.edit(active,lang.id,text,caret)} appliedSource={saved[active].appliedSource} completions={completions} key={projectEpoch+'-'+active+'-'+lang.id} files={outputNames} onSaveSource={saveSource} onSelectFile={setShown} lines={lines} activeLine={activeLine} warnings={warnings} lang={lang} onApply={(prog,hasMain,source) => {
                    const imported=new Set(shared.flatMap(s=>s.kind==='function'?[s.name]:[]));
                    const local=prog.filter(s=>s.kind!=='function'||!imported.has(s.name));
                    applyFile({kind:'apply',program:local,hasMain,source});
                    if(mobile)setTab('blocks');
                  }} /> : <pre className="console">{output.lines.map((l) => l.text).join('\n')}</pre>}</div>
              {!mobile && <section className="live-output" data-open={outputOpen}>
                <header><button className="output-toggle" aria-expanded={outputOpen} onClick={()=>setGeometry(g=>({...g,output:!g.output}))}>
                  <Icon d={ICONS.foldOutput} size={15}/>Output</button><span>{cur ? 'Step ' + (idx + 1) : 'Press Run to watch your code work'}</span><button onClick={() => setView('console')}>{cur?.plot?'Plot in console':'Console'} {'\u2197'}</button></header>
                {outputOpen&&<><pre aria-live="polite" data-empty={!cur?.output.length}>{cur?.output.length ? cur.output.slice(-4).join('\n') : 'Run the program to see its output here.'}</pre>
                {!!cur?.memory.variables.length && <div className="values">{cur.memory.variables.slice(-8).map((v, i) => <button key={i} onClick={() => setView('mem')} className={v.changed ? 'changed' : ''}>{v.name} = {v.value}</button>)}</div>}
                </>}
              </section>}
            </div>} />
        </div>
        {mobile && view && <div className="msheet-panel" data-expanded={expandedPanel}>
          <div className="panel-actions">
          <strong>{TITLES[view]}</strong>
          <button aria-label={expandedPanel?'Collapse panel':'Expand panel'} aria-expanded={expandedPanel} onClick={()=>expandPanel(v=>!v)}>{expandedPanel?'Collapse':'Expand'}</button>
          <button className="sheet-close" aria-label="Close panel" onClick={()=>setView(null)}>Close</button></div>
          <div ref={panelTabs} className="chips-row" role="group" aria-label="Panel">{layout.dock.map((id) => <button key={id} aria-pressed={id === view} className={id === view ? 'on' : ''} onClick={() => setView(id)}><Icon d={ICONS[id]} size={15} />{TITLES[id]}</button>)}</div>
          <div className="sidebody">{side[view]}</div></div>}
      </div>
      {mobile
        ? <nav className="bottomnav" aria-label="Main">{nav.map((n) => <button key={n.id} className={n.on ? 'on' : ''} aria-pressed={n.on} onClick={n.go}><Icon d={ICONS[n.icon]} size={20} /><span>{n.label}</span></button>)}</nav>
        : <footer className="statusbar">
          <span className="execution-state" data-running={playing}>{steps.length ? `Step ${Math.max(idx + 1, 0)}/${steps.length}` : 'Ready'}</span><span className="spacer" />
          <button onClick={() => {setFocusMode(false);setView('bigo');}}><Icon d={ICONS.bigo} size={13} />Speed {cx.time}</button>
          <button onClick={() => setView('quality')}><Icon d={ICONS.quality} size={13} />Code tips {q.score}</button>
          <button onClick={swap}><Icon d={ICONS.swap} size={13} />Swap panes</button>
          {focusMode&&<button onClick={()=>setFocusMode(false)}>Exit focus mode</button>}
          <button title="Appearance" onClick={() => {setFocusMode(false);setView('theme');}}><Icon d={ICONS.theme} size={13} />{theme.name}</button>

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
      {lab && <StudioLab baseline={baseline} pin={pin} mode={lab} practice={practice} files={saved} active={active} graph={graph} program={full} langs={langs} lang={lang}
        steps={steps} index={idx} input={simInput} close={()=>setLab(null)} seek={i=>{seek(i);setView('exec');}}
        jump={(file,id)=>{
          setLab(null); reset();setViewing(null);setShown(0);
          if(file!==active) show(saved,file);
          setTab('blocks');if(display==='code')setDisplay('split');setFocus(id);
        }}/>}
      {navigate && <Navigate commands={navigate==='commands'} lines={lines} attachments={other}
        attachment={i=>{reset();setViewing(i);setTab('code');if(display==='blocks')setDisplay('split');}}
        help={title=>{setHelpSearch(title);openGuide('help');}}
        code={i=>{
          reset();setViewing(null);setShown(0);setTab('code');
          if(display==='blocks')setDisplay('split');
          setPickedLine(i);setFocus(lineOwners[i]);requestFocus(n=>n+1);
        }}
        search={symbolSearch} files={saved} keywords={lang.highlight?.keywords??[]} replace={edit=>{
        if(editProject(edit)){
          remember();
          setToast('Renamed '+edit.target.name+' to '+edit.to+'. Undo from the File menu.');
        }
      }} graph={graph} menus={menus} close={()=>setNavigate(false)} jump={(file,id)=>{
        reset(); setViewing(null); setShown(0);
        if (file!==active) show(saved,file);
        setPickedLine(undefined);requestFocus(n=>n+1);
        setTab('blocks'); if (display==='code') setDisplay('split');
        setFocus(id);
      }}/>}
      {studio&&<BuildStudio close={()=>openStudio(false)}/>}
      {timeline&&<WorkspaceTimeline initial={timeline} current={current} recent={recent}
        close={()=>openTimeline(undefined)} capture={()=>{rememberWorkspace();}}
        undo={projectHistory.peek()?.label} redo={projectHistory.peek(true)?.label}
        replay={kind=>{reset();editProject(kind);}}
        restore={point=>{
          if(!langs.some(l=>l.id===point.language)){setToast('Load the missing language pack before restoring.');return;}
          reopen(point);openTimeline(undefined);
        }}/>}
      {support&&<SupportDialog close={()=>setSupport(false)}/>}
      {windowDrafts&&<WindowDraftDialog items={windowDrafts} active={slot} open={openWindow} close={()=>setWindowDrafts(undefined)}/>}
      {confirmNew&&<NewWorkspaceDialog name={projectName} count={saved.length+other.length}
        cancel={()=>setConfirmNew(false)} confirm={newProject}/>}
      <dialog ref={startDialog} className="start-point" aria-labelledby="start-title" onClose={()=>setStartError('')}>
        <h2 id="start-title">Choose a start point</h2>
        {startError&&<p role="alert">{startError}</p>}
        <p>{saved[active].name} has no main function. Choose where execution should begin.</p>
        {saved.map((f,i)=>f.hasMain&&<button key={i} onClick={()=>startAt(i)}>Use {f.name}</button>)}
        {program.some(s=>s.kind==='custom'&&s.block.endsWith('.native_unit'))
          ? <p>Add the entry point in the source editor and apply your changes.</p>
          : <>
            {program.map(s=>s.kind==='function'&&!s.params.length&&<button key={s.id} onClick={()=>startAt(active,s.name)}>Create main calling {s.name}()</button>)}
            <button onClick={()=>startAt(active)}>Create main for top-level statements</button>
          </>}
        <button onClick={()=>startDialog.current?.close()}>Keep as library</button>
      </dialog>
      {preview && <PatchPreview plan={preview.plan}
        stale={preview.files!==saved||preview.attachments!==other||preview.output!==lines||preview.index!==active}
        archive={()=>reviewArchive(saved,other,active,preview.plan)} close={()=>setPreview(null)}/>}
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

function NewWorkspaceDialog({name,count,cancel,confirm}:{name:string;count:number;cancel:()=>void;confirm:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close?.();},[]);
  return <dialog ref={ref} className="graft-dialog reset-workspace" aria-labelledby="new-title"
    aria-describedby="new-message" onCancel={cancel}>
    <h2 id="new-title">Start a new workspace?</h2>
    <p id="new-message">This closes {name} ({count} {count===1?'file':'files'}) and discards unsaved changes, including unapplied code edits. Saved files on disk stay unchanged.</p>
    <div><button className="btn" autoFocus onClick={cancel}>Cancel</button>
      <button className="primary" onClick={confirm}>Discard changes and start new</button></div>
  </dialog>;
}

function WindowDraftDialog({items,active,open,close}:{items:DraftSummary[];active:string;open:(key:string)=>Promise<void>;close:()=>void}){
  const [preview,setPreview]=useState<Draft>();
  async function inspect(slot:string,previous:boolean){
    setBusy(true);setError('');setPreview(undefined);
    try{
      const copy=await new DraftSession(slot).restore(previous);
      if(!copy)throw Error();
      setPreview(copy);
    }catch{setError('No readable copy for this revision.');}
    finally{setBusy(false);}
  }
  const ref=useRef<HTMLDialogElement>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close?.();},[]);
  return <dialog ref={ref} className="graft-dialog" aria-labelledby="windows-title"
    onCancel={event=>{event.preventDefault();if(!busy)close();}}>
    <h2 id="windows-title">Window drafts</h2>
    <p>Opening another draft saves this workspace locally first. Files on disk stay unchanged.</p>
    {!items.length&&<p>No window drafts saved yet.</p>}
    {items.map(item=><p key={item.slot}>
      <button className="btn" disabled={busy||active===item.slot} onClick={async()=>{
        setBusy(true);
        try{await open(item.slot);}
        catch{setBusy(false);setError('Could not save this workspace or open the selected draft.');}
      }}>{item.slot===active?'Current': 'Open'} {item.name} ({item.slot==='current'?'original':item.slot.slice(7,13)})</button>
      {' '}{new Date(item.updated).toLocaleString()}
      <button className="btn" disabled={busy} onClick={()=>inspect(item.slot,false)}>Preview</button>
      <button className="btn" disabled={busy} onClick={()=>inspect(item.slot,true)}>Previous revision</button>
    </p>)}
    {preview&&<section aria-live="polite">
      <h3>{preview.name} ({preview.language})</h3>
      <p>{preview.files.length} files, {preview.other.length} attachments, {preview.editors?.length??0} code drafts</p>
      <p>{preview.files.slice(0,10).map(f=>f.name).join(', ')}</p>
      <pre style={{maxHeight:'20vh',overflow:'auto'}}>{preview.editors?.[0]?.text.slice(0,1200)??preview.files[preview.active]?.program.slice(0,20).map(s=>s.kind).join(' → ')}</pre>
      <button className="btn" onClick={()=>void saveText('graft-recovery.json',JSON.stringify(preview)).catch(()=>setError('Could not export this copy.'))}>Export recovery copy</button>
    </section>}
    {error&&<p role="alert">{error}</p>}
    <button className="btn" disabled={busy} autoFocus onClick={close}>Close</button>
  </dialog>;
}
