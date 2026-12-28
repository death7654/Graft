import type { SourceFile, ImportMode } from '../languages/project';
import type { ForeignFile } from '../languages/importProject';

export interface Draft {
  active: number; files: SourceFile[]; other: ForeignFile[];
  language: string; mode: ImportMode; name: string;
}
let database: Promise<IDBDatabase> | undefined;
let previous: Draft | undefined;

function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('graft-drafts', 1);
    request.onupgradeneeded = () => {
      for (const store of ['files', 'other', 'meta']) request.result.createObjectStore(store);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Draft database blocked'));
  });
}

export async function restoreDraft(): Promise<Draft | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['files', 'other', 'meta']);
    const meta = tx.objectStore('meta').get('current');
    const files = tx.objectStore('files').getAll();
    const other = tx.objectStore('other').getAll();
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => {
      if (!meta.result || !files.result[meta.result.active]) return resolve(undefined);
      previous = { ...meta.result, files: files.result, other: other.result };
      resolve(previous);
    };
  });
}

// Transactions serialize writes. A failed write invalidates the incremental baseline.
let pending = Promise.resolve();
export function saveDraft(draft: Draft) {
  const write = async () => {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['files', 'other', 'meta'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      try {
        for (const key of ['files', 'other'] as const) {
          if (previous?.[key] === draft[key]) continue;
          const store = tx.objectStore(key);
          if (!previous) store.clear();
          draft[key].forEach((file, i) => {
            if (previous?.[key][i] !== file) store.put(file, i);
          });
          if (previous && previous[key].length > draft[key].length) store.delete(IDBKeyRange.lowerBound(draft[key].length));
        }
        const { name, active, language, mode } = draft;
        tx.objectStore('meta').put({ name, active, language, mode }, 'current');
      } catch (e) { tx.abort(); reject(e); }
    });
    previous = draft;
  };
  const result = pending.then(write);
  pending = result.catch(() => { previous = undefined; });
  return result;
}

// Reuse unchanged file snapshots, ignoring volatile Blockly identifiers.
const snapshots = new WeakMap<object, string>();
function stable(file: object) {
  let value = snapshots.get(file);
  if (value === undefined) {
    value = JSON.stringify(file, (k, v) => k === 'id' ? undefined : v);
    snapshots.set(file, value);
  }
  return value;
}
export function snapshotOf(draft: Draft) {
  return [JSON.stringify([draft.name, draft.language, draft.mode, draft.active, draft.files.length]),
    ...draft.files.map(stable), ...draft.other.map(stable)];
}
export function sameSnapshot(a: string[], b: string[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
