import type { ProjectFile, RunRequest, RunResult } from '../engine/native/types';
export type { RunRequest, RunResult };
/** All desktop-only calls live here; every function has a browser fallback. */
const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: call } = await import('@tauri-apps/api/core');
  return call<T>(cmd, args);
}
const download = (filename: string, content: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  a.download = filename; a.click(); URL.revokeObjectURL(a.href);
};

export const canRunNative = inTauri;
export const runNative = (request: RunRequest) => invoke<RunResult>('run_native', { request });

export const stopNative = () => invoke<void>('stop_native');
export async function onRunOutput(f: (chunk: string) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<string>('run-output', (e) => f(e.payload));
}

/** Desktop: writes into the user's Downloads folder and returns the path. Browser: starts a download and returns null. */
export async function saveText(filename: string, content: string): Promise<string | null> {
  if (inTauri()) { try { return await invoke<string>('save_text', { filename, content }); } catch { /* command not available: fall through to download */ } }
  download(filename, content); return null;
}

/** Lets the user pick one or more files and returns their text. Resolves to [] when the dialog is cancelled. */
export function openTextFiles(accept = '.json', multiple = true): Promise<{ name: string; text: string }[]> {
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange = async () => resolve(await Promise.all([...(i.files ?? [])].map(async (f) => ({ name: f.name, text: await f.text() }))));
    i.oncancel = () => resolve([]);
    i.click();
  });
}

/* ---------- language pack storage ----------
 * Desktop: one JSON file per pack in the app's "languages" folder, so packs can also be dropped in by hand.
 * Browser: localStorage. */
export interface StoredPack { file: string; text: string }
const KEY = 'graft-packs';
const readLocal = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>; } catch { return {}; } };
const writeLocal = (m: Record<string, string>) => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* storage unavailable */ } };

export const packStore = {
  async list(): Promise<StoredPack[]> {
    if (inTauri()) { try { return (await invoke<[string, string][]>('list_language_packs')).map(([file, text]) => ({ file, text })); } catch { /* fall back */ } }
    return Object.entries(readLocal()).map(([file, text]) => ({ file, text }));
  },
  async save(id: string, text: string): Promise<void> {
    if (inTauri()) { try { await invoke('save_language_pack', { id, content: text }); return; } catch { /* fall back */ } }
    writeLocal({ ...readLocal(), [id]: text });
  },
  async remove(id: string): Promise<void> {
    if (inTauri()) { try { await invoke('remove_language_pack', { id }); return; } catch { /* fall back */ } }
    const m = readLocal(); delete m[id]; writeLocal(m);
  },
  /** Where packs live on disk (desktop only). */
  async folder(): Promise<string | null> {
    if (!inTauri()) return null;
    try { return await invoke<string>('language_packs_dir'); } catch { return null; }
  },
};

/** Desktop: writes the files, with their folders, into a new folder in Downloads. */
export const exportProject = (name: string, files: ProjectFile[]) => invoke<string>('export_project', { name, files });
