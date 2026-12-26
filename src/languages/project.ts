import type { CodeLine, LanguageConfigJSON, Stmt } from '../types';
import { exprsOf, walkExpr, walkStmts } from '../types/ast';
import { generate } from './generator';

export type SourceFile = { name: string; program: Stmt[]; libs?: string };
export type ImportMode = 'import' | 'copy';
export type OutputFile = { name: string; lines: CodeLine[] };
type Fn = Extract<Stmt, { kind: 'function' }>;

const fnsOf = (p: Stmt[]) => p.filter((s): s is Fn => s.kind === 'function');
const calls = (p: Stmt[]) => {
  const out = new Set<string>();
  walkStmts(p, (s) => { if (s.kind === 'invoke') out.add(s.name); exprsOf(s).forEach((e) => walkExpr(e, (x) => { if (x.k === 'call') out.add(x.name); })); });
  return out;
};
const moduleName = (n: string) => { const m = n.replace(/\W/g, '_').replace(/^(\d)/, '_$1'); return m === 'main' ? 'main_file' : m || 'module'; };
const line = (text: string): CodeLine => ({ text, scaffold: true });
const libLines = (libs: string | undefined, l: LanguageConfigJSON) => (libs ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  .map((lib) => line(/^(#|import |from |const |local )|require/.test(lib) ? lib : (l.modules?.library ?? '{lib}').replace(/\{lib\}/g, lib)));

/** The source files a project turns into. The first one is the file being edited, and the one that runs. */
/** Arranges the files the way the language's `project` section asks, and adds its own files. */
export function buildProject(files: SourceFile[], active: number, l: LanguageConfigJSON, mode: ImportMode, name = 'my-project'): { outputs: OutputFile[]; warnings: string[] } {
  const p = l.project;
  if (!p) return buildSources(files, active, l, mode, name);
  const blocks: string[] = [];
  files.forEach((f) => walkStmts(f.program, (s) => { if (s.kind === 'custom' && s.block === `${l.id}.use_lib`) blocks.push((s.fields.lib ?? '').split(/::|\./)[0]); }));
  const deps = [...new Set([...files.flatMap((f) => (f.libs ?? '').split(',')), ...blocks].map((x) => x.trim()).filter((x) => /^[A-Za-z0-9_-]+$/.test(x) && !p.std?.includes(x)))];
  const built = buildSources(p.imports === false ? files.map((f) => ({ ...f, libs: '' })) : files, active, l, mode, name);
  const fill = (t: string) => t.replace(/\{name\}/g, name.replace(/[^A-Za-z0-9_-]/g, '_')).replace(/\{deps\}/g, deps.map((d) => p.dependency.replace('{lib}', d)).join(p.separator ?? '\n'));
  const outputs = built.outputs.map((o, i) => ({ ...o, name: i === 0 ? p.entry : p.source.replace('{file}', o.name) }));
  Object.entries(p.files).forEach(([file, text]) => outputs.push({ name: file, lines: fill(text).split('\n').map(line) }));
  return { outputs, warnings: built.warnings };
}

function buildSources(files: SourceFile[], active: number, l: LanguageConfigJSON, mode: ImportMode, name = 'my-project'): { outputs: OutputFile[]; warnings: string[] } {
  const me = files[active]; const m = l.modules; const others = files.filter((_, i) => i !== active);
  const own = new Set(fnsOf(me.program).map((f) => f.name));
  const externs = others.flatMap((f) => fnsOf(f.program)).filter((f) => !own.has(f.name));
  const main = `main.${l.fileExtension}`;
  if (mode === 'copy' || !m) {
    const g = generate([...externs, ...me.program], l);
    return { outputs: [{ name: main, lines: [...libLines([me, ...others].map((f) => f.libs).filter(Boolean).join(','), l), ...g.lines] }], warnings: g.warnings };
  }
  const warnings: string[] = []; const outputs: OutputFile[] = []; const done = new Set<SourceFile>();
  const everything = files.flatMap((f) => f.program);
  const importsFor = (self: SourceFile, queue: SourceFile[]) => {
    const used = calls(self.program); const lines: CodeLine[] = [];
    for (const f of others) {
      if (f === self) continue;
      const names = fnsOf(f.program).map((x) => x.name).filter((n) => used.has(n) && !fnsOf(self.program).some((o) => o.name === n));
      if (!names.length) continue;
      lines.push(line(m.import.replace(/\{module\}/g, moduleName(f.name)).replace(/\{names\}/g, names.join(', '))));
      if (!done.has(f)) { done.add(f); queue.push(f); }
    }
    return lines;
  };
  const queue: SourceFile[] = [];
  const g = generate(me.program, l, { externs, callers: everything });
  outputs.push({ name: main, lines: [...libLines(me.libs, l).filter((x) => !g.lines.some((y) => y.text === x.text)), ...importsFor(me, queue), ...g.lines] });
  warnings.push(...g.warnings);
  for (let i = 0; i < queue.length; i++) {
    const f = queue[i]; const name = moduleName(f.name); const fns = fnsOf(f.program);
    const mod = generate(fns, l, { externs: externs.filter((x) => !fns.includes(x)), callers: everything, module: true });
    warnings.push(...mod.warnings);
    const head = [...libLines(f.libs, l), ...importsFor(f, queue)];
    const tail = m.export ? [line(m.export.replace('{names}', fns.map((x) => x.name).join(', ')))] : [];
    outputs.push({ name: `${name}.${l.fileExtension}`, lines: [...head, ...mod.lines, ...tail] });
    if (m.header) {
      const includes = mod.lines.filter((x) => x.scaffold && x.text.startsWith('#include'));
      const protos = mod.lines.filter((x) => !x.text.startsWith(' ') && x.text.endsWith(') {')).map((x) => line(x.text.replace(/ \{$/, ';')));
      outputs.push({ name: `${name}.h`, lines: [line('#pragma once'), ...includes, ...protos] });
    }
  }
  return { outputs, warnings: [...new Set(warnings)] };
}
