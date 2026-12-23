import type { LanguageConfigJSON } from '../types';
import { parseCode } from './parser';
import type { SourceFile } from './project';

export type ForeignFile = { path: string; text: string; reason: string };
export interface Imported { language: string; files: SourceFile[]; active: number; other: ForeignFile[] }

const SKIP = /(^|\/)(node_modules|target|dist|build|venv|__pycache__|\.[^/]+)(\/|$)/;
const TEXT = /\.(py|c|h|cpp|hpp|cc|js|mjs|ts|tsx|jsx|lua|rs|java|go|rb|sh|json|toml|yaml|yml|md|txt|html|css)$|(^|\/)(Makefile|Dockerfile)$/i;
const STANDARD = /<(stdio\.h|string\.h|stdlib\.h|iostream|string|vector)>/;
/** Whether a picked file is worth reading at all. */
export const readable = (path: string, size: number) => size <= 200_000 && TEXT.test(path) && !SKIP.test(path);

/** Turns the source files of an existing project into block files where the parser can, and keeps the rest as text. */
export function importProject(picked: { path: string; text: string }[], langs: LanguageConfigJSON[], prefer?: LanguageConfigJSON): Imported | null {
  const ext = (p: string) => p.slice(p.lastIndexOf('.') + 1).toLowerCase();
  const stem = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
  const count = (l: LanguageConfigJSON) => picked.filter((f) => ext(f.path) === l.fileExtension).length;
  const lang = prefer ?? [...langs].sort((a, b) => count(b) - count(a))[0];
  if (!lang || !picked.length) return null;
  const modules = new Set(picked.map((f) => stem(f.path)));
  const files: SourceFile[] = []; const other: ForeignFile[] = [];
  for (const f of picked) {
    // Blocks are language-neutral, so each file is read with its own language's pack.
    const own = ext(f.path) === lang.fileExtension ? lang : langs.find((l) => l.fileExtension === ext(f.path));
    if (!own) { other.push({ ...f, reason: 'Graft has no blocks for this file type' }); continue; }
    const r = parseCode(f.text, own);
    if (!r.prog) { other.push({ ...f, reason: `Line ${r.error?.line}: ${r.error?.msg}` }); continue; }
    const libs = f.text.split(/\r?\n/).map((x) => x.trim())
      .filter((x) => /^(import |from \S+ import |#include <|(const|local) .*require\()/.test(x) && !x.includes(',') && !STANDARD.test(x) && ![...modules].some((m) => new RegExp(`\\b${m.replace(/\W/g, '\\$&')}\\b`).test(x)));
    const base = stem(f.path).replace(/\W/g, '_') || 'file';
    let name = base;
    for (let n = 2; files.some((x) => x.name === name); n++) name = `${base}_${n}`;
    files.push({ name, program: r.prog, libs: libs.join(', ') });
  }
  return { language: lang.id, files, active: Math.max(files.findIndex((f) => f.name === 'main'), 0), other };
}
