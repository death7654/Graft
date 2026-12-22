/** Checks the untrusted "native" section of a language pack. */
const BARE_COMMAND = /^[A-Za-z0-9_][A-Za-z0-9_.+-]*$/;
/** Programs that run whatever text they are given, or raise privileges. */
const SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh', 'cmd', 'powershell', 'pwsh', 'wscript', 'cscript', 'mshta', 'env', 'xargs', 'sudo', 'doas', 'su', 'busybox', 'nohup', 'osascript']);
const PLACEHOLDERS = ['flags', 'entry', 'sources', 'output', 'libs'];

export const safeCommand = (c: string) => BARE_COMMAND.test(c) && !SHELLS.has(c.toLowerCase().replace(/\.(exe|com|bat|cmd)$/, '')) && !/\.(bat|cmd|ps1|sh)$/i.test(c);
/** Relative, no "..", no hidden files, no drive letters or backslashes. */
export const safePath = (p: string) => p.length <= 200 && p.split('/').length <= 8 && p.split('/').every((s) => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(s));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && !x.includes('\0'));

export function validateNative(raw: unknown): string[] {
  const out: string[] = [];
  const err = (p: string, m: string) => out.push(`native${p}: ${m}`);
  if (!isObj(raw)) return ['native: must be an object'];
  if (!Array.isArray(raw.presets) || !raw.presets.length) err('.presets', 'needs at least one { "command": ... }');
  else raw.presets.forEach((p, i) => {
    if (!isObj(p) || typeof p.command !== 'string' || !safeCommand(p.command)) return err(`.presets[${i}].command`, 'must be a plain program name (no path, spaces or shell)');
    for (const k of ['flags', 'libs'] as const) if (p[k] !== undefined && !texts(p[k])) err(`.presets[${i}].${k}`, 'must be an array of text');
  });
  for (const k of ['build', 'run'] as const) {
    const v = raw[k]; if (v === undefined) continue;
    if (!texts(v)) { err(`.${k}`, 'must be an array of arguments, not a command line'); continue; }
    v.forEach((a) => { for (const m of a.matchAll(/\{(\w+)\}/g)) if (!PLACEHOLDERS.includes(m[1])) err(`.${k}`, `unknown placeholder {${m[1]}}`); });
  }
  const path = (p: string, v: unknown) => { if (typeof v !== 'string' || !safePath(v)) err(p, 'must be a relative path inside the project'); };
  if (raw.artifact !== undefined) path('.artifact', raw.artifact);
  for (const [k, max] of [['timeoutSecs', 60], ['buildTimeoutSecs', 300]] as const) if (raw[k] !== undefined && !(typeof raw[k] === 'number' && (raw[k] as number) >= 1 && (raw[k] as number) <= max)) err(`.${k}`, `must be 1 to ${max}`);
  if (raw.errorLine !== undefined && raw.errorLine !== 'first' && raw.errorLine !== 'last') err('.errorLine', 'must be "first" or "last"');
  const pr = raw.project;
  if (pr === undefined) return out;
  if (!isObj(pr)) return [...out, 'native.project: must be an object'];
  path('.project.entry', pr.entry);
  if (pr.name !== undefined && !(typeof pr.name === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(pr.name))) err('.project.name', 'letters, digits, - and _ only');
  if (pr.functions !== undefined) {
    const f = pr.functions;
    if (!isObj(f)) err('.project.functions', 'must be an object');
    else { path('.project.functions.path', f.path); for (const k of ['declare', 'header'] as const) if (f[k] !== undefined && !texts(f[k])) err(`.project.functions.${k}`, 'must be an array of lines'); if (f.prefix !== undefined && typeof f.prefix !== 'string') err('.project.functions.prefix', 'must be text'); }
  }
  if (pr.files !== undefined) {
    if (!isObj(pr.files)) err('.project.files', 'must map file paths to arrays of lines');
    else for (const [p, lines] of Object.entries(pr.files)) { path(`.project.files["${p}"]`, p); if (!texts(lines)) err(`.project.files["${p}"]`, 'must be an array of lines'); }
  }
  return out;
}
