import type { SourceFile } from './project';
import type { ForeignFile } from './importProject';
import { validPath } from '../services/archive';

export type ProjectText = { encoding?:import('../services/sourceBytes').Encoding; path: string; text: string };

/** Reconstruct folder-relative paths without flattening sibling packages. */
export function sourceTree(files: SourceFile[], other: ForeignFile[]): ProjectText[] {
  const all: ProjectText[] = [...files.flatMap(f => f.original ? [f.original] : []), ...other];
  const root = all[0]?.path.split('/')[0] + '/';
  const prefix = all.every(f => f.path.startsWith(root)) ? root.length : 0;
  const seen = new Set<string>();
  return all.map(f => {
    // Validate before stripping the shared directory, including single-file imports.
    if(!validPath(f.path))throw Error('Invalid source path '+f.path);
    const path = f.path.slice(prefix);
    if (!validPath(path) || seen.has(path.toLowerCase())) throw new Error('Invalid or duplicate source path ' + path);
    seen.add(path.toLowerCase());
    return {path,text:f.text,...(f.encoding?{encoding:f.encoding}:{})};
  });
}
