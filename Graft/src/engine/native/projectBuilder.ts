/** Lays generated code out the way the language's native tools expect it. */
import { generate } from '../../languages/generator';
import { buildProject, type ImportMode, type SourceFile } from '../../languages/project';
import type { CodeLine, LanguageConfigJSON, Stmt } from '../../types';
import { walkStmts } from '../../types/ast';
import type { NativeConfig } from './types';

export interface BuiltFile { path: string; lines: CodeLine[] }
export const fileText = (f: BuiltFile) => f.lines.map((l) => l.text).join('\n') + '\n';

const scaffold = (text: string): CodeLine => ({ text, scaffold: true });

/** The entry file is always first. Without a "project" section this is the ordinary source file output. */
export function buildNativeProject(files: SourceFile[], active: number, l: LanguageConfigJSON, mode: ImportMode, config: NativeConfig | null): { files: BuiltFile[]; warnings: string[] } {
  const project = config?.project;
  if (!project) {
    const r = buildProject(files, active, l, mode);
    return { files: r.outputs.map((o) => ({ path: o.name, lines: o.lines })), warnings: r.warnings };
  }
  // A project build has one program: functions from the other files are merged in.
  const me = files[active];
  const own = new Set(me.program.flatMap((s) => (s.kind === 'function' ? [s.name] : [])));
  const externs = files.flatMap((f, i) => (i === active ? [] : f.program.filter((s) => s.kind === 'function' && !own.has(s.name))));
  const prog: Stmt[] = [...externs, ...me.program];
  const split = project.functions;
  const g = generate(prog, l, { splitFunctions: !!split });
  const libs = buildProject(files, active, l, 'copy').outputs[0].lines;
  const libCount = libs.length - generate(prog, l).lines.length; // library lines the person asked for
  const head = libs.slice(0, libCount);
  const out: BuiltFile[] = [];
  const defs = new Set<string>();
  walkStmts(prog, (s) => { if (s.kind === 'function') defs.add(s.id); });
  const fns = split && g.functions?.length ? g.functions : undefined;
  const declare = fns ? (split!.declare ?? []).map(scaffold) : [];
  // Inner attributes such as #![allow(..)] must stay at the very top of the file.
  let top = 0; while (g.lines[top]?.text.startsWith('#!')) top++;
  out.push({ path: project.entry, lines: [...g.lines.slice(0, top), ...head, ...declare, ...g.lines.slice(top)] });
  if (fns) out.push({ path: split!.path, lines: [...(split!.header ?? []).map(scaffold), ...head, ...(g.imports ?? []).map(scaffold), ...fns.map((x) => (x.blockId && defs.has(x.blockId) ? { ...x, text: (split!.prefix ?? '') + x.text } : x))] });
  const name = project.name ?? 'graft_project';
  for (const [path, lines] of Object.entries(project.files ?? {})) out.push({ path, lines: lines.map((t) => scaffold(t.replace(/\{name\}/g, name))) });
  return { files: out, warnings: g.warnings };
}
