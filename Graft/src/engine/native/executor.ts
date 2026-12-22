/** Turns a configuration and project files into the request the desktop backend runs. */
import { COMPILE_ARGS, INTERPRET_ARGS, splitArgs } from './config';
import type { NativeConfig, ProjectFile, RunRequest, RunSettings } from './types';

export function createRunRequest(config: NativeConfig | null, s: RunSettings, files: ProjectFile[], stdin: string): RunRequest {
  const entry = files[0].path;
  const ext = entry.slice(entry.lastIndexOf('.'));
  const sources = files.map((f) => f.path).filter((p) => p.endsWith(ext) && !p.endsWith('.h'));
  const artifact = config?.artifact ?? 'graft_program';
  const flags = splitArgs(s.flags); const libs = splitArgs(s.libs);
  // Single pass over whole arguments, so text from settings or file names is never expanded again.
  const expand = (args: string[]) => args.flatMap((a) =>
    a === '{flags}' ? flags : a === '{libs}' ? libs : a === '{sources}' ? sources
      : [a.replace(/\{(entry|output)\}/g, (_, k: string) => (k === 'entry' ? entry : artifact))]);
  const project = !!config?.project;
  const compiled = project ? !!config!.build : s.compiled;
  const base = { files, stdin, timeoutSecs: s.timeout, buildTimeoutSecs: config?.buildTimeoutSecs ?? 60 };
  const program = s.command.trim();
  if (!compiled) return { ...base, build: null, artifact: null, run: { program, args: expand(config?.build ? INTERPRET_ARGS : config?.run ?? INTERPRET_ARGS) } };
  return { ...base, build: { program, args: expand(config?.build ?? COMPILE_ARGS) }, artifact, run: { program: null, args: expand(config?.build ? config.run ?? [] : []) } };
}
