import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { udfAdapter, udfToFunction, udfWithDependencies, formatArgs, parseArgs } from '../src/engine/udf';
import { buildNativeProject, createRunRequest, defaultSettings, errorBlock, fileText, nativeConfig, normalizeNewlines, sameOutput, validateNative, safeCommand, safePath } from '../src/engine/native';
import { runProgram } from '../src/engine/interpreter';
import { BUILTIN } from '../src/languages/builtin';
import { validatePack } from '../src/languages/pack';
import { parseCode } from '../src/languages/parser';
import { generate } from '../src/languages/generator';
import type { LanguageConfigJSON, Stmt } from '../src/types';

const rust = validatePack(JSON.parse(readFileSync('examples/language-packs/rust.json', 'utf8')));
const LANGS: LanguageConfigJSON[] = [...BUILTIN, rust.pack!];
const has = (cmd: string) => spawnSync(cmd, [cmd === 'lua' ? '-v' : '--version']).status === 0;

const defs = [
  { name: 'fact', params: ['n'], body: 'if(n <= 1, 1, n * fact(n - 1))' },
  { name: 'square', params: ['x'], body: 'x * x' },
  { name: 'sumsq', params: ['a', 'b'], body: 'square(a) + square(b)' },
  { name: 'sign', params: ['v'], body: 'if(v > 0, 1, if(v < 0, -1, 0))' },
];
const lookup = (n: string) => defs.find((d) => d.name === n);
const program = (): Stmt[] => {
  const fns = [...udfWithDependencies('fact', lookup), ...udfWithDependencies('sumsq', lookup), ...udfWithDependencies('sign', lookup)];
  const call = (id: string, name: string, args: string): Stmt => ({ id, kind: 'print', value: { k: 'call', name, args: parseArgs(args) } });
  return [...fns, call('p1', 'fact', '5'), call('p2', 'sumsq', '3, 4'), call('p3', 'sign', '-7')];
};

describe('language-independent UDFs', () => {
  it('lowers if() to returns and pulls in callees first', () => {
    expect(udfWithDependencies('sumsq', lookup).map((f) => f.name)).toEqual(['square', 'sumsq']);
    expect(udfToFunction(defs[0]).body[0]).toMatchObject({ kind: 'if', body: [{ kind: 'return' }], orelse: [{ kind: 'return' }] });
  });
  it('handles mutual recursion', () => {
    const two: Record<string, { name: string; params: string[]; body: string }> = {
      even: { name: 'even', params: ['n'], body: 'if(n == 0, true, odd(n - 1))' },
      odd: { name: 'odd', params: ['n'], body: 'if(n == 0, false, even(n - 1))' },
    };
    expect(udfWithDependencies('even', (n) => two[n]).map((f) => f.name).sort()).toEqual(['even', 'odd']);
  });
  it('rejects what has no block version', () => {
    expect(() => udfToFunction({ name: 'f', params: ['a'], body: '1 + if(a, 1, 2)' })).toThrow(/whole result/);
    expect(() => udfToFunction({ name: 'f', params: ['a'], body: 'abs(a)' })).toThrow(/no block version/);
  });
  it('keeps expressions in call arguments (was turned into 0)', () => {
    for (const text of ['n - 1', '(a + b) * 2, fact(n - 1)', 'a - (b - c)', '"x, y", !done']) expect(formatArgs(parseArgs(text))).toBe(text);
    expect(parseArgs('nums[0]')).toEqual([{ k: 'var', n: 'nums[0]' }]);
  });
  it('takes language limits from the pack', () => {
    const c = udfAdapter(BUILTIN.find((l) => l.id === 'c')!);
    expect(udfAdapter(rust.pack!).validateFunction({ name: 'mod', params: [], body: '1' })[0]).toMatch(/reserved/);
    expect(c.validateFunction(defs[0])).toEqual([]);
  });
});

describe('native configuration safety', () => {
  it('refuses shells, paths and escaping files', () => {
    for (const bad of ['sh', 'bash', 'cmd.exe', 'PowerShell', '/bin/python', '../x', 'a b', 'run.bat']) expect(safeCommand(bad), bad).toBe(false);
    for (const bad of ['/a', '../a', '.cargo/config.toml', 'a/../b', 'C:\\x']) expect(safePath(bad), bad).toBe(false);
    expect(validateNative({ presets: [{ command: 'bash' }] })).not.toEqual([]);
    expect(validateNative({ presets: [{ command: 'cargo' }], build: 'cargo build && rm -rf /' })).not.toEqual([]);
    expect(validatePack({ ...rust.pack, native: { presets: [{ command: 'sh' }] } }).pack).toBeUndefined();
  });
  it('never expands placeholders that arrive through settings', () => {
    const cfg = nativeConfig(BUILTIN.find((l) => l.id === 'c')!)!;
    const r = createRunRequest(cfg, { ...defaultSettings(cfg), flags: '{sources}' }, [{ path: 'main.c', content: '' }], '');
    expect(r.build!.args).toEqual(['{sources}', 'main.c', '-o', 'graft_program', '-lm']);
  });
  it('gives packs saved without "native" the built-in settings, and unknown languages none', () => {
    const py = BUILTIN.find((l) => l.id === 'python')!;
    const old = { ...py, native: undefined };
    expect(nativeConfig(old, BUILTIN)).toBe(py.native);
    expect(nativeConfig({ ...old, id: 'mine' }, BUILTIN)).toBeNull();
  });
});

describe('output comparison', () => {
  it('ignores only the Windows line-ending difference', () => {
    expect(sameOutput('120\r\n25\r\n', '120\n25')).toBe(true);
    expect(sameOutput('120\r\n26\r\n', '120\n25')).toBe(false);
    expect(sameOutput('12025', '120\n25')).toBe(false);
  });
});

describe('Rust project', () => {
  const l = rust.pack!;
  const cfg = nativeConfig(l)!;
  const built = () => buildNativeProject([{ name: 'main', program: program() }], 0, l, 'import', cfg);
  it('has the manifest, entry and functions files', () => {
    expect(rust.errors).toEqual([]);
    const { files } = built();
    expect(files.map((f) => f.path)).toEqual(['src/main.rs', 'src/functions.rs', 'Cargo.toml']);
    expect(fileText(files[0])).toContain('mod functions;');
    expect(fileText(files[0])).not.toContain('fn fact');
    expect(fileText(files[1])).toContain('pub fn fact(n: i32) -> i32 {');
    expect(fileText(files[2])).toContain('name = "graft_project"');
  });
  it('reads its single-file code back', () => {
    const code = generate(program(), l).lines.map((x) => x.text).join('\n');
    const back = parseCode(code, l);
    expect(back.error, code).toBeUndefined();
    expect(generate(back.prog!, l).lines.map((x) => x.text).join('\n')).toBe(code);
  });
  it('maps a diagnostic in a second file back to its block', () => {
    const { files } = built();
    const line = files[1].lines.findIndex((x) => x.blockId?.startsWith('udf:fact')) + 1;
    expect(errorBlock(`error[E0308]: mismatched types\n --> src/functions.rs:${line}:5`, files)).toBe(files[1].lines[line - 1].blockId);
  });
  it('writes void functions without a return type', () => {
    const code = generate([{ id: 'f', kind: 'function', name: 'hello', params: [], body: [{ id: 'p', kind: 'print', value: { k: 'str', v: 'hi' } }] }], l).lines.map((x) => x.text).join('\n');
    expect(code).toContain('fn hello() {');
  });
});

/* The same requests the desktop backend receives, executed for real. */
describe('UDF programs build and run like the simulator', () => {
  for (const l of LANGS) {
    const cfg = nativeConfig(l)!;
    const settings = defaultSettings(cfg);
    it.skipIf(!has(settings.command))(`${l.id}`, () => {
      const prog = program();
      const want = (runProgram(prog, 5000).at(-1)?.output ?? []).join('\n');
      expect(want).toBe('120\n25\n-1');
      const { files } = buildNativeProject([{ name: 'main', program: prog }], 0, l, 'import', cfg);
      const req = createRunRequest(cfg, settings, files.map((f) => ({ path: f.path, content: fileText(f) })), '');
      const dir = mkdtempSync(join(tmpdir(), 'graft-native-'));
      for (const f of req.files) { mkdirSync(dirname(join(dir, f.path)), { recursive: true }); writeFileSync(join(dir, f.path), f.content); }
      if (req.build) { const b = spawnSync(req.build.program, req.build.args, { cwd: dir, encoding: 'utf8' }); expect(b.status, b.stderr).toBe(0); }
      const r = spawnSync(req.run.program ?? join(dir, req.artifact!), req.run.args, { cwd: dir, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
      expect(normalizeNewlines(r.stdout).trim()).toBe(want);
    }, 120_000);
  }
});
