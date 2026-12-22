import type { LanguageConfigJSON } from '../../types';
import type { NativeConfig, RunSettings } from './types';

export const COMPILE_ARGS = ['{flags}', '{sources}', '-o', '{output}', '{libs}'];
export const INTERPRET_ARGS = ['{flags}', '{entry}', '{libs}'];

/**
 * A pack's own settings, or the built-in ones with the same id (packs saved before "native" existed).
 * null means the language has no native run configured; the person may still type a command.
 */
export const nativeConfig = (l: LanguageConfigJSON, builtins: LanguageConfigJSON[] = []): NativeConfig | null =>
  l.native ?? builtins.find((b) => b.id === l.id)?.native ?? null;

export function defaultSettings(c: NativeConfig | null, preset = 0): RunSettings {
  const p = c?.presets[preset];
  return { command: p?.command ?? '', flags: join(p?.flags), libs: join(p?.libs), compiled: !!c?.build, timeout: c?.timeoutSecs ?? 5 };
}

const join = (a: string[] = []) => a.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ');
/** Splits on spaces; quotes keep a part together. */
export const splitArgs = (s: string) => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
