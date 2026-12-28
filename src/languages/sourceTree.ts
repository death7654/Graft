import type { SourceFile } from './project';
import type { ForeignFile } from './importProject';
import { validPath } from '../services/archive';

export type ProjectText = { path: string; text: string };

/** Reconstruct folder-relative paths without flattening sibling packages. */
export function sourceTree(files: SourceFile[], other: ForeignFile[]): ProjectText[] {
  const all: ProjectText[] = [...files.flatMap(f => f.original ? [f.original] : []), ...other];
  const root = all[0]?.path.split('/')[0] + '/';
  const prefix = all.every(f => f.path.startsWith(root)) ? root.length : 0;
  const seen = new Set<string>();
  return all.map(f => {
    const path = f.path.slice(prefix);
    if (!validPath(path) || seen.has(path.toLowerCase())) throw new Error('Invalid or duplicate source path ' + path);
    seen.add(path.toLowerCase());
    return { path, text: f.text };
  });
}
