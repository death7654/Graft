import {readSourceFile,sourceBytes,type SourceText,type Encoding,type ProjectEntry} from './sourceBytes';
/** All desktop-only calls live here; every function has a browser fallback. */
const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: call } = await import('@tauri-apps/api/core');
  return call<T>(cmd, args);
}
const download = (filename: string, content: BlobPart) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  a.download = filename; a.click(); URL.revokeObjectURL(a.href);
};

export interface RunRequest { containerImage?:string; debug?:DebugSettings; code: string; entry: string; project: boolean; command: string; flags: string[]; libs: string[]; compiled: boolean; stdin: string; timeoutSecs: number; extra: { name: string; content: string }[] }
export interface RunResult { stage: 'compile' | 'run'; code: number | null; stdout: string; stderr: string }
export const canRunNative = inTauri;
export const installedRuntimeTools=(language:string)=>inTauri()
  ?invoke<[string,string][]>('installed_runtime_tools',{language})
  :Promise.resolve<[string,string][]>([]);
export const runNative = (request: RunRequest) => invoke<RunResult>('run_native', { request });

export const stopNative = () => invoke<void>('stop_native');
export async function onRunOutput(f: (chunk: string) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<string>('run-output', (e) => f(e.payload));
}

/** Desktop: writes into the user's Downloads folder and returns the path. Browser: starts a download and returns null. */
export async function saveText(filename: string, content: string, encoding?:Encoding): Promise<string | null> {
  if (inTauri()) { try { return await invoke<string>('save_text', { filename, content, encoding }); } catch { /* command not available: fall through to download */ } }
  download(filename, encoding?sourceBytes(content,encoding):content); return null;
}

/** Projects in the working folder. Desktop only. */
const desktop = <T>(cmd: string, args: Record<string, unknown>) => (inTauri() ? invoke<T>(cmd, args) : Promise.reject(new Error('Project folders need the desktop app')));
export type OpenedProject={recovery?:string|null;json:string;revision:string;conflict:string|null};
export type SavedProject={path:string;revision:string};
export const workspace = {
  pick: () => desktop<string | null>('pick_folder', {}),
  save: (root: string, name: string, files: ProjectEntry[],expectedRevision?:string) => desktop<SavedProject>('save_project', {
    root,name,expectedRevision,files:files.map(([path,text])=>[path,text]),
    encodings:Object.fromEntries(files.flatMap(([path,,encoding])=>encoding?[[path,encoding]]:[]))
  }),
  list: (root: string) => desktop<string[]>('list_projects', { root }),
  previous: (root: string, name: string) => desktop<string>('previous_project', { root, name }),
  load: (root: string, name: string) => desktop<OpenedProject>('load_project', { root, name }),
  remove: (root: string, name: string) => desktop<boolean>('remove_project', { root, name }),
};

/** Lets the user pick one or more files and returns their text. Resolves to [] when the dialog is cancelled. */
/** Picks a whole folder; `keep` decides which files are read. */
export const installedPackages=(language:string)=>inTauri()
  ?invoke<string[]>('installed_packages',{language}):Promise.resolve<string[]>([]);

export function openFolder(keep: (path: string, size: number) => boolean, onCatalog?:(names:Record<string,string[]>)=>void): Promise<(SourceText & {path:string})[]> {
  return new Promise((resolve, reject) => {
    const i = document.createElement('input'); i.type = 'file'; i.setAttribute('webkitdirectory', '');
    i.onchange = async () => {
      try {
        const files=[...(i.files??[])];
        if(files.length&&onCatalog)onCatalog(await versionedFolderPackages(files));
        const chosen = files.map(f => ({ f, path: f.webkitRelativePath || f.name })).filter(x => keep(x.path, x.f.size));
        const metadata = chosen.find(x => /^[^/]+\/project\.json$/.test(x.path));
        if (metadata) {
          const {text} = await readSourceFile(metadata.f);
          try {
            const project = JSON.parse(text);
            if (project.format === 'graft-1' || (Array.isArray(project.files) && project.files.length && project.files.every((f: {program: unknown}) => Array.isArray(f?.program)))) {
              resolve([{ path: metadata.path, text }]); return;
            }
          } catch { /* unrelated project.json */ }
        }
        const result: (SourceText & {path:string})[] = [];
        for (let at = 0; at < chosen.length; at += 16) {
          result.push(...await Promise.all(chosen.slice(at, at + 16).map(async x => ({ path: x.path, ...await readSourceFile(x.f) }))));
        }
        resolve(result);
      } catch (error) { reject(error); }
    };
    i.oncancel = () => resolve([]);
    i.click();
  });
}

export function decodeSource(bytes:ArrayBuffer) {
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  if(text.includes('\0'))throw Error('Binary files cannot be opened as source.');
  return text;
}
export function chooseSource(accept=""):Promise<(SourceText & {name:string})|undefined>{
  return new Promise((resolve,reject)=>{
    const input=document.createElement('input');
    input.type='file';
    input.accept=accept;
    input.oncancel=()=>resolve(undefined);
    input.onchange=async()=>{
      const file=input.files?.[0];
      if(!file)return resolve(undefined);
      try {
        if(file.size>8*1024*1024)throw Error('Choose a source file up to 8 MiB.');
        resolve({name:file.name,...await readSourceFile(file)});
      }catch(e){reject(e);}
    };
    input.click();
  });
}

export function openTextFiles(accept = '.json', multiple = true): Promise<(SourceText & {name:string})[]> {
  return new Promise((resolve,reject) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange=()=>Promise.all([...(i.files??[])].map(async f=>({name:f.name,...await readSourceFile(f)}))).then(resolve,reject);
    i.oncancel = () => resolve([]);
    i.click();
  });
}

/* ---------- language pack storage ----------
 * Desktop: one JSON file per pack in the app's "languages" folder, so packs can also be dropped in by hand.
 * Browser: localStorage. */
export interface StoredPack { file: string; text: string }
const KEY = 'graft-packs';
const readLocal = ():Record<string,string>=>{
  const data=JSON.parse(localStorage.getItem(KEY)??'{}');
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.values(data).some(x=>typeof x!=='string'))
    throw Error('Cannot read saved language packs.');
  return data;
};

export const packStore = {
  async list(): Promise<StoredPack[]> {
    if(inTauri())return (await invoke<[string,string][]>('list_language_packs')).map(([file,text])=>({file,text}));
    return Object.entries(readLocal()).map(([file,text])=>({file,text}));
  },
  async pendingInstall():Promise<string|null>{
    return inTauri()?invoke<string|null>('pending_pack_install'):null;
  },
  async saveAll(packs:[string,string][]):Promise<void>{
    if(inTauri())return invoke<void>('save_language_packs',{packs});
    localStorage.setItem(KEY,JSON.stringify({...readLocal(),...Object.fromEntries(packs)}));
  },
  async remove(id:string):Promise<void>{
    if(inTauri())return invoke<void>('remove_language_pack',{id});
    const data=readLocal();
    delete data[id];
    localStorage.setItem(KEY,JSON.stringify(data));
  },
  /** Where packs live on disk (desktop only). */
  async folder(): Promise<string | null> {
    if (!inTauri()) return null;
    try { return await invoke<string>('language_packs_dir'); } catch { return null; }
  },
};

import {blockRegistry,SCHEMA_VERSION,type BlockPresenceReport,type LanguageBlockModule} from '../languages/contracts';

export async function languageBlockModules():Promise<LanguageBlockModule[]>{
  const modules=inTauri()?await invoke<LanguageBlockModule[]>('language_block_modules'):blockRegistry.all();
  if(modules.some(m=>m.schema_version!==SCHEMA_VERSION))throw Error('Language schema changed. Re-index the project.');
  return modules;
}
export async function validateBlockReport(report:BlockPresenceReport){
  if(report.schema_version!==SCHEMA_VERSION)throw Error('Stale report. Re-index the source.');
  if(inTauri())await invoke<void>('validate_block_report',{report});
}

// Only inspect paths supplied by the folder chooser.
export function folderPackages(files:Iterable<{webkitRelativePath:string}>){
  const npm=new Set<string>(),python=new Set<string>();
  for(const {webkitRelativePath:path} of files){
    const pkg=/^[^/]+\/node_modules\/((?:@[\w.-]+\/)?[a-zA-Z_][\w.-]*)\/package\.json$/.exec(path)?.[1];
    if(pkg&&npm.size<4096&&!pkg.includes('..'))npm.add(pkg);
    const py=/\/site-packages\/([a-zA-Z]\w*)(?:\/__init__)?\.py$/.exec(path)?.[1];
    if(py&&python.size<4096)python.add(py);
  }
  return {javascript:[...npm],typescript:[...npm],python:[...python]};
}

// Read only top-level installed manifests. A package.json dependency range
// alone is not evidence that any matching version is present.
export async function versionedFolderPackages(files:File[]){
  const names=folderPackages(files);
  const versions=new Map<string,string>();
  const manifests:File[]=[];
  for(const file of files){
    const path=file.webkitRelativePath;
    const py=/\/site-packages\/([A-Za-z]\w*)-(\d+\.\d+\.\d+)\.dist-info\/METADATA$/.exec(path);
    if(py)versions.set('py:'+py[1].toLowerCase(),py[2]);
    if(manifests.length<4096&&file.size<=262144&&/^[^/]+\/node_modules\/(?:@[\w.-]+\/)?[A-Za-z_][\w.-]*\/package\.json$/.test(path))
      manifests.push(file);
  }
  for(let start=0;start<manifests.length;start+=16){
    await Promise.all(manifests.slice(start,start+16).map(async file=>{
      const name=file.webkitRelativePath.split('/').slice(2,-1).join('/');
      try{
        const data=JSON.parse(await file.text());
        if(data.name===name&&typeof data.version==='string'&&/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(data.version))
          versions.set(name,data.version);
      }catch{/* Retain the bare import name if metadata is unreadable. */}
    }));
  }
  const npm=names.javascript.map(name=>versions.has(name)?name+'@'+versions.get(name):name);
  const python=names.python.map(name=>{
    const version=versions.get('py:'+name.toLowerCase());
    return version?name+'@'+version:name;
  });
  return {javascript:npm,typescript:npm,python};
}

export function editorServer(language:string){
  if(!inTauri())return null;
  return language==='cpp'||language==='c'?'clangd':language==='python'?'pylsp':null;
}
export function editorDiagnostics(language:string,text:string){
  if(!editorServer(language))return Promise.reject(new Error('Language server unavailable'));
  return invoke<{total:number;items:{line:number;column:number;severity:number;message:string}[]}>(
    'editor_diagnostics',{language,text});
}
export function editorLsp(language:string,text:string,line:number,character:number,hover:boolean){
  if(!editorServer(language))return Promise.reject(new Error('Language server unavailable'));
  return invoke<unknown>('editor_lsp',{language,text,line,character,hover});
}

export interface DebugSettings {session:string;lines:number[];condition:string}
export interface DebugPause {
  session:string;ticket:number;reason:string;
  frames:{name:string;line:number;source?:{path?:string;name?:string}}[];
  locals:{name:string;value:string;type?:string}[];
}
export type DebugAction='continue'|'stepIn'|'next'|'stepOut';
export const debugStep=(ticket:number,action:DebugAction)=>invoke<void>('debug_step',{ticket,action});
export async function onDebugPause(callback:(pause:DebugPause)=>void){
  const {listen}=await import('@tauri-apps/api/event');
  return listen<DebugPause>('debug-paused',event=>callback(event.payload));
}

export type GitChange={path:string;xy:string;conflict:boolean};
export type GitRepo={session:number;root:string;branch:string;changes:GitChange[];history:string};
export type GitPreview={sides?:[string,string]|null;text:string;revision:string;blocked:string|null};
export type GitEdit='stage'|'unstage'|'commit';
export const localGit={
  pick:()=>desktop<GitRepo|null>('git_pick',{}),
  refresh:(session:number)=>desktop<GitRepo>('git_action',{session,action:'refresh',path:'',message:''}),
  close:(session:number)=>desktop<null>('git_action',{session,action:'close',path:'',message:''}),
  review:(session:number,action:GitEdit,path:string)=>desktop<GitPreview>('git_action',{session,action,path,message:''}),
  apply:(session:number,action:GitEdit,path:string,revision:string,message:string)=>
    desktop<GitRepo>('git_action',{session,action,path,revision,message}),
};
export const terminal={
  pick:()=>desktop<import('./buildProfiles').Folder|null>('terminal_pick',{}),
  close:(session:number,forget=true)=>desktop<void>('terminal_close',{session,forget}),
  run:(session:number,folder:string,program:string,args:string[],input:string)=>
    desktop<Omit<RunResult,'stage'>>('terminal_run',{session,folder,program,args,input}),
  async listen(session:number,append:(chunk:string)=>void){
    const {listen}=await import('@tauri-apps/api/event');
    return listen<[number,string]>('terminal-output',e=>{if(e.payload[0]===session)append(e.payload[1]);});
  }
};

export async function openStudyPanel(id:string){
  if(inTauri())return invoke<void>('open_study_panel',{id});
  if(!id)return;
  const url=new URL(location.href);url.hash=id;
  if(!window.open(url,'graft-study','popup,width=600,height=720'))throw Error('Allow pop-ups to open the study panel.');
}
