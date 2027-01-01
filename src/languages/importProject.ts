import {isDataset} from '../services/dataset';
import type { LanguageConfigJSON } from '../types';
import { parseCode } from './parser';
import type { SourceFile } from './project';

export type ForeignFile = { encoding?:import('../services/sourceBytes').Encoding; path: string; text: string; reason: string };
import {resolveReferences,type Reference} from './references';
import type {BlockPresenceReport} from './contracts';
export interface Imported { reports:BlockPresenceReport[];references:Reference[]; language: string; files: SourceFile[]; active: number; other: ForeignFile[] }

const SKIP = /(^|\/)(node_modules|target|dist|build|venv|__pycache__|\.[^/]+)(\/|$)/;
const TEXT = /\.(py|c|h|hh|ipp|inl|tpp|inc|cpp|hpp|cc|js|mjs|ts|tsx|jsx|lua|rs|java|go|rb|sh|json|toml|yaml|yml|md|txt|html|css|csv|tsv|arff|xml|sql|ini|cfg|properties|proto|graphql|cmake|cxx|hxx|kt|swift|dart|cs|php|scala|jl|hs|lhs|asm|s|m|mm|ex|exs|erl|clj|zig|nim|ml|fs|f90|cob|pl|ps1|sol|groovy|gradle|svelte|vue)$|(^|\/)(Makefile|Dockerfile|LICENSE|README|Gemfile)$/i;
const STANDARD = /<(stdio\.h|string\.h|stdlib\.h|iostream|string|vector)>/;
const ext = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase();
export function languageIndex(langs: LanguageConfigJSON[]) {
  const index = new Map<string, LanguageConfigJSON>();
  for (const l of langs) for (const x of [l.fileExtension, ...l.extensions ?? []]) {
    if (!index.has(x.toLowerCase())) index.set(x.toLowerCase(), l);
  }
  return index;
}
export const readable = (path: string, size: number, index?: Map<string, LanguageConfigJSON>) =>
  size >= 0 && !SKIP.test(path) && (TEXT.test(path) || !!index?.has(ext(path)));

export type Picked = { encoding?:import('../services/sourceBytes').Encoding; path: string; text: string;mtime?:number };
export type Reader = (file:Picked, lang:LanguageConfigJSON)=>ReturnType<typeof parseCode>;
function* convert(picked: Picked[], langs: LanguageConfigJSON[], prefer?: LanguageConfigJSON, read:Reader=(f,l)=>parseCode(f.text,l,undefined,undefined,{path:f.path})): Generator<void, Imported | null> {
  const stem = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
  const index = languageIndex(prefer ? [prefer, ...langs] : langs);
  const counts = new Map<LanguageConfigJSON, number>();
  for (const f of picked) {
    const l = index.get(ext(f.path));
    if (l) counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  let lang = prefer ?? [...langs].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))[0];
  if (!lang || !picked.length) return null;
  const modules = new Set(picked.map(f => stem(f.path)));
  const names = new Set<string>();
  const next = new Map<string, number>();
  const reports:BlockPresenceReport[]=[];
  const files: SourceFile[] = [], other: ForeignFile[] = [];
  for (const f of picked) {
    yield;
    if (f.path.endsWith('/project.json') && f.text.includes('"files"') && f.text.includes('"language"')) {
      other.push({ ...f, reason: 'Project metadata' });
      continue;
    }
    if(isDataset(f.path)){other.push({...f,reason:'Dataset'});continue;}
    const own = index.get(ext(f.path));
    if (!own) { other.push({ ...f, reason: 'Graft has no blocks for this file type' }); continue; }
    if (f.text.length > 500_000) { other.push({ ...f, reason: 'Large source kept as text' }); continue; }
    let r;
    try { r = read(f,own); }
    catch (e) { other.push({ ...f, reason: String(e) }); continue; }
    reports.push(r.report);
    if (!r.prog) { other.push({ ...f, reason: 'Line ' + r.error?.line + ': ' + r.error?.msg }); continue; }
    const libs = f.text.split(/\r?\n/).map(x => x.trim()).filter(x =>
      /^(import |from \S+ import |#include <|(const|local) .*require\()/.test(x) &&
      !x.includes(',') && !STANDARD.test(x) && !x.match(/\w+/g)?.some(token => modules.has(token)));
    const base = stem(f.path).replace(/\W/g, '_').replace(/^(\d)/, '_$1') || 'file';
    const key = base.toLowerCase();
    let name = base, n = next.get(key) ?? 2;
    while (names.has(name.toLowerCase())) name = base + '_' + n++;
    names.add(name.toLowerCase());
    next.set(key, n);
    const hasMain=r.report.tier==='FallbackLexical'?undefined:!!r.report.present_counts.Entrypoint;
    files.push({ name, original: f, program: r.prog, hasMain, libs: libs.join(', ') });
  }
  // Headers and helper files can outnumber the translation unit containing main.
  const entries=files.filter(f=>f.hasMain);
  if(!prefer&&entries.length===1)lang=index.get(ext(entries[0].original!.path))??lang;
  const detected=files.findIndex(f=>f.hasMain&&index.get(ext(f.original!.path))?.id===lang.id);
  // Opening the first runnable tab is a convenience, not a persistent
  // choice between independent executables in a multi-target project.
  if(detected>=0&&!prefer&&entries.length===1)files[detected].entry=true;
  return { reports,references:resolveReferences(reports),language: lang.id, files, active: detected>=0?detected:Math.max(files.findIndex(f => f.name === 'main'), 0), other };
}

export function importProject(picked: Picked[], langs: LanguageConfigJSON[], prefer?: LanguageConfigJSON) {
  const work = convert(picked, langs, prefer);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

export async function importInBatches(picked: Picked[], langs: LanguageConfigJSON[], prefer?: LanguageConfigJSON,
    signal?:AbortSignal, progress?:(count:number)=>void, read?:Reader) {
  let count=0;
  const work = convert(picked, langs, prefer,read);
  let start = performance.now();
  for (;;) {
    if (signal?.aborted) return null;
    const step = work.next();
    if (step.done) return step.value;
    count++;
    if (performance.now() - start > 16) {
      progress?.(count-1);
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
}
