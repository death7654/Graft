import { dependencies, importLine } from './libraries';
import type { CodeLine, LanguageConfigJSON, Expr, Stmt } from '../types';
import { exprsOf, walkExpr, walkStmts } from '../types/ast';
import { generate } from './generator';

export type SourceFile = { appliedSource?:import('./sourceIR').SourceRecord; name: string; program: Stmt[]; entry?: boolean; hasMain?:boolean; original?: { encoding?:import('../services/sourceBytes').Encoding; path: string; text: string }; libs?: string };
export type ImportMode = 'import' | 'copy';
export type OutputFile = { name: string; lines: CodeLine[] };
type ClassBlock = Extract<Stmt, { kind: 'custom' }>;
const classesOf = (program: Stmt[]) => program.filter((s): s is ClassBlock => s.kind === 'custom' && (s.block === 'cpp.class_def' || s.block==='cpp.derived_class'));
type Fn = Extract<Stmt, { kind: 'function' }>;

const fnsOf = (p: Stmt[]) => p.filter((s): s is Fn => s.kind === 'function');
// Parameter inference needs only the first call to each function.
function calls(program: Stmt[]) {
  const first = new Map<string, Expr[]>();
  const note = (name: string, args: Expr[]) => { if (!first.has(name)) first.set(name, args); };
  walkStmts(program, s => {
    if (s.kind === 'custom' && s.block === 'cpp.derived_class') note('type:' + s.fields.base, []);
    if (s.kind === 'custom' && s.block === 'cpp.object') note('type:' + s.fields.type, []);
    if (s.kind === 'invoke') note(s.name, s.args);
    exprsOf(s).forEach(e => walkExpr(e, x => { if (x.k === 'call') note(x.name, x.args); }));
  });
  return first;
}
const moduleName = (n: string) => { const m = n.replace(/\W/g, '_').replace(/^(\d)/, '_$1'); return m === 'main' ? 'main_file' : m || 'module'; };
const line = (text: string): CodeLine => ({ text, scaffold: true });
const libLines = (libs: string | undefined, l: LanguageConfigJSON) => (libs ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  .map(lib => line(importLine(lib, l)));

export function entryOf(files: SourceFile[], active: number, detectMain=false) {
  const pinned = files.findIndex(f => f.entry);
  if(pinned>=0)return pinned;
  if(!detectMain||files[active]?.hasMain)return active;
  const first=files.findIndex(file=>file.hasMain);
  return first>=0&&!files.some((file,i)=>i!==first&&file.hasMain)?first:active;
}

/** Index definitions once. Only the entry executes top-level statements. */
export function resolveModules(files: SourceFile[], active: number) {
  const entry = files[active];
  const defs = new Map(files.map(f => [f, fnsOf(f.program)]));
  const classes = new Map(files.map(f => [f, classesOf(f.program)]));
  const providers = new Map<string, SourceFile>();
  const ambiguous = new Set<string>();
  const order = new Map(files.map((f, i) => [f, i]));
  const warnings = new Set<string>();
  const importWarnings = new Set<string>();
  for (const [file, functions] of defs) for (const fn of functions) {
    if (providers.has(fn.name)) ambiguous.add(fn.name);
    else providers.set(fn.name, file);
  }
  for (const [file, types] of classes) for (const type of types) {
    const key = 'type:' + type.fields.name;
    if (providers.has(key)) ambiguous.add(key);
    else providers.set(key, file);
  }
  const queue = [entry];
  const names = new Map([[entry, 'main']]);
  const taken = new Set(['main']);
  const edges = new Map<SourceFile, Map<SourceFile, string[]>>();
  const argumentsByName = new Map<string, Expr[]>();
  const callers = new Map<SourceFile, SourceFile[]>();
  const shared: Fn[] = [];
  const seen = new Set(defs.get(entry)!.map(fn => fn.name));
  const source = (f: SourceFile) => f === entry ? f.program : [...classes.get(f)!, ...defs.get(f)!];
  for (let i = 0; i < queue.length; i++) {
    const file = queue[i];
    // A preserved local include already supplies its definitions. Emitting
    // another generated translation unit can duplicate symbols at link time.
    const includes=new Set<string>();
    for(const s of file.program){
      if(s.kind!=='custom'||!['cpp.code','c.code'].includes(s.block))continue;
      const path=/^#\s*include\s*"([^"]+)"/.exec(s.fields.code??'')?.[1];
      if(path)includes.add(path.replace(/^\.\//,''));
    }
    const local = new Set(defs.get(file)!.map(fn => fn.name));
    for (const type of classes.get(file)!) local.add('type:' + type.fields.name);
    const selected = new Map<SourceFile, string[]>();
    for (const [name, args] of calls(source(file))) {
      if (!argumentsByName.has(name)) argumentsByName.set(name, args);
      const target = providers.get(name);
      if (!target || local.has(name)) continue;
      const origin=target.original?.path;
      if(origin&&includes.size&&/\.(?:hh?|hpp|hxx)$/i.test(origin)){
        const parts=origin.split('/');
        if(parts.some((_,i)=>includes.has(parts.slice(i).join('/'))))continue;
      }
      if (ambiguous.has(name)) warnings.add('Multiple definitions of ' + name + ', using ' + target.name);
      if (target === entry) {
        importWarnings.add(file.name + ' calls entry function ' + name + '. Use Copy definitions.');
        continue;
      }
      if (!selected.has(target)) selected.set(target, []);
      selected.get(target)!.push(name);
    }
    const sorted = new Map([...selected].sort(([a], [b]) => order.get(a)! - order.get(b)!));
    edges.set(file, sorted);
    for (const target of sorted.keys()) {
      if (!callers.has(target)) callers.set(target, []);
      callers.get(target)!.push(file);
      if (names.has(target)) continue;
      const base = moduleName(target.name);
      let name = base, n = queue.length + 1;
      while (taken.has(name.toLowerCase())) name = base + '_' + n++;
      taken.add(name.toLowerCase());
      names.set(target, name);
      queue.push(target);
      for (const fn of defs.get(target)!) {
        if (!seen.has(fn.name)) shared.push(fn);
        else warnings.add('Conflicting function ' + fn.name + ' in ' + target.name);
        seen.add(fn.name);
      }
    }
  }
  // Remove leaves iteratively to detect cycles without recursive traversal.
  const remaining = new Map(queue.map(f => [f, edges.get(f)!.size]));
  const leaves = queue.filter(f => !remaining.get(f));
  for (let i = 0; i < leaves.length; i++) for (const parent of callers.get(leaves[i]) ?? []) {
    const count = remaining.get(parent)! - 1;
    remaining.set(parent, count);
    if (!count) leaves.push(parent);
  }
  if (leaves.length !== queue.length) importWarnings.add('Circular module imports may require Copy definitions.');
  return { entry, queue, defs, classes, edges, argumentsByName, names, shared, source, importWarnings, warnings: [...warnings] };
}

export function buildProject(files: SourceFile[], active: number, l: LanguageConfigJSON, mode: ImportMode, name = 'my-project', graph = resolveModules(files, active)) {
  const { entry, queue, defs, classes, edges, argumentsByName, names, shared, source } = graph;
  const warnings = new Set(graph.warnings);
  if (mode === 'import' && l.modules) graph.importWarnings.forEach(w => warnings.add(w));
  const outputs: OutputFile[] = [];
  const m = l.modules, p = l.project;
  const main = p?.entry ?? 'main.' + l.fileExtension;
  const libs = (f: SourceFile) => p?.imports === false ? [] : libLines(f.libs, l);
  const emit = (file: string, lines: CodeLine[]) => outputs.push({ name: file, lines });
  const path = (file: string) => p ? p.source.replace('{file}', file) : file;
  if (!m || mode === 'copy') {
    const types = queue.slice(1).flatMap(file => classes.get(file)!);
    const g = generate([...types, ...shared, ...entry.program], l,{hasMain:entry.hasMain});
    g.warnings.forEach(w => warnings.add(w));
    emit(main, [...new Set(queue.flatMap(libs).map(x => x.text))].map(line).concat(g.lines));
  } else {
    for (const file of queue) {
      const module = file !== entry;
      const imports: CodeLine[] = [];
      const externs: Fn[] = [];
      if (!module && m.declare) for (const target of queue.slice(1)) imports.push(line(m.declare.replace('{module}', names.get(target)!)));
      for (const [target, used] of edges.get(file)!) {
        const wanted = new Set(used);
        externs.push(...defs.get(target)!.filter(fn => wanted.has(fn.name)));
        imports.push(line(m.import.replace(/\{module\}/g, names.get(target)!).replace(/\{names\}/g, used.join(', '))));
      }
      const headerTypes = module && m.header ? classes.get(file)! : [];
      const g = generate(headerTypes.length ? defs.get(file)! : source(file), l, { externs, argumentsByName, module, hasMain:file.hasMain });
      g.warnings.forEach(w => warnings.add(w));
      const existing = new Set(g.lines.map(x => x.text));
      const unique = [...new Set(libs(file).map(x => x.text))].filter(text => !existing.has(text));
      const lines = [...unique.map(line), ...imports.filter(x => !existing.has(x.text)), ...g.lines];
      if (module && m.export) lines.push(line(m.export.replace('{names}', defs.get(file)!.map(fn => fn.name).join(', '))));
      const base = names.get(file)!;
      if (headerTypes.length) lines.unshift(line('#include "' + base + '.h"'));
      emit(module ? path(base + '.' + l.fileExtension) : main, lines);
      if (module && m.header) {
        const includes = g.lines.filter(x => x.scaffold && x.text.startsWith('#include'));
        const protos = g.lines.filter(x => !x.text.startsWith(' ') && x.text.endsWith(') {')).map(x => line(x.text.replace(/ \{$/, ';')));
        const types = headerTypes.length ? generate(headerTypes, l, { module: true }) : { lines: [], warnings: [] };
        types.warnings.forEach(w => warnings.add(w));
        const declarations = headerTypes.length ? [...imports, ...types.lines] : includes;
        emit(path(base + '.h'), [line('#pragma once'), ...declarations, ...protos]);
      }
    }
  }
  if (p) {
    const deps = new Set<string>();
    const add = (lib: string) => { if (lib.trim()) deps.add(lib.trim()); };
    for (const file of queue) {
      file.libs?.split(',').forEach(x => add(x.trim()));
      walkStmts(source(file), s => { if (s.kind === 'custom' && s.block === l.id + '.use_lib') add((s.fields.lib ?? '').split('::')[0]); });
    }
    const manifest = dependencies(deps, l, warnings);
    for (const [file, text] of Object.entries(p.files)) emit(file, text.replace(/\{name\}/g, name.replace(/[^A-Za-z0-9_-]/g, '_')).replace(/\{deps\}/g, manifest).split('\n').map(line));
  }
  return { outputs, warnings: [...warnings] };
}
