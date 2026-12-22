import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
// Lua only understands -v
const has = (cmd: string) => { try { return spawnSync(cmd, [cmd.startsWith('lua') ? '-v' : '--version']).status === 0; } catch { return false; } };
const TOOL: Record<string, string> = { python: 'python3', javascript: 'node', c: 'gcc', cpp: 'g++' };
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN } from '../src/languages/builtin';
import { generate } from '../src/languages/generator';
import { runProgram } from '../src/engine/interpreter';
import { normalizeNewlines } from '../src/engine/native/output';
import type { Expr, Stmt } from '../src/types';

const n = (v: number): Expr => ({ k: 'num', v }); const v = (x: string): Expr => ({ k: 'var', n: x }); const s = (x: string): Expr => ({ k: 'str', v: x });
const bin = (op: string, a: Expr, b: Expr): Expr => ({ k: 'bin', op, a, b });
let id = 0; const I = () => `e${++id}`;
const set = (name: string, value: Expr): Stmt => ({ id: I(), kind: 'set', name, value });
const print = (value: Expr): Stmt => ({ id: I(), kind: 'print', value });
const push = (name: string, value: Expr): Stmt => ({ id: I(), kind: 'push', name, value });
const rep = (times: Expr, body: Stmt[]): Stmt => ({ id: I(), kind: 'repeat', times, body });
const loopFor = (name: string, from: Expr, to: Expr, body: Stmt[]): Stmt => ({ id: I(), kind: 'for', name, from, to, body });
const iff = (cond: Expr, body: Stmt[], orelse?: Stmt[]): Stmt => ({ id: I(), kind: 'if', cond, body, orelse });
const whl = (cond: Expr, body: Stmt[]): Stmt => ({ id: I(), kind: 'while', cond, body });
const brk = (): Stmt => ({ id: I(), kind: 'break' }); const cont = (): Stmt => ({ id: I(), kind: 'continue' });
const chg = (name: string, value: Expr): Stmt => ({ id: I(), kind: 'change', name, value });

const programs: Record<string, Stmt[]> = {
  sample: [set('total', n(0)), rep(n(4), [set('total', bin('+', v('total'), n(2))), push('nums', v('total'))]), iff(bin('>', v('total'), n(5)), [print(v('total'))]),
    print({ k: 'len', a: v('nums') }), print({ k: 'idx', a: v('nums'), b: n(2) })],
  nested: [set('count', n(0)), loopFor('a', n(0), n(5), [iff(bin('==', bin('%', v('a'), n(2)), n(0)), [cont()]), loopFor('b', n(0), n(4), [iff(bin('>', v('b'), n(2)), [brk()]), chg('count', n(1)), set('last', v('b'))])]),
    print(v('count')), print(v('last'))],
  firstInNested: [set('i0', n(3)), whl(bin('>', v('i0'), n(0)), [set('inner', bin('*', v('i0'), n(10))), chg('i0', n(-1)), iff(bin('==', v('i0'), n(1)), [print(v('inner'))])]), print(v('inner'))],
  arithmetic: [set('a', n(20)), set('b', n(7)), set('c', n(3)),
    print(bin('-', v('a'), bin('-', v('b'), v('c')))), print(bin('-', bin('-', v('a'), v('b')), v('c'))), print(bin('/', v('a'), v('b'))), print(bin('%', v('a'), v('b'))),
    print(bin('*', bin('+', v('a'), v('b')), v('c'))), print(bin('+', v('a'), bin('*', v('b'), v('c')))), print(bin('/', bin('-', n(0), v('a')), v('b'))),
    print(bin('<', v('a'), bin('<', v('b'), v('c')))), print({ k: 'not', a: bin('<', v('a'), v('b')) }), print(bin('and', bin('>', v('a'), n(1)), bin('or', bin('<', v('b'), n(1)), bin('==', v('c'), n(3))))),
    print(bin('/', v('a'), bin('/', v('b'), n(2))))],
  arith: [set('a', n(20)), set('b', n(7)), set('c', n(3)), print(bin('-', v('a'), bin('-', v('b'), v('c')))), print(bin('-', bin('-', v('a'), v('b')), v('c'))), print(bin('/', v('a'), v('b'))), print(bin('%', v('a'), v('b'))), print(bin('*', bin('+', v('a'), v('b')), v('c'))), print(bin('/', v('a'), bin('/', v('b'), n(2))))],
  text: [set('name', s('graft')), print(v('name')), iff(bin('==', v('name'), s('graft')), [print(s('yes'))], [print(s('no'))]), iff(bin('!=', v('name'), s('graft')), [print(s('bad'))]), print({ k: 'len', a: v('name') })],
};

const dir = mkdtempSync(join(tmpdir(), 'graft-'));
const run = (lang: string, code: string): string => {
  const f = (ext: string) => { const p = join(dir, `${lang}-${++id}.${ext}`); writeFileSync(p, code); return p; };
  if (lang === 'python') return execFileSync('python3', [f('py')]).toString();
  if (lang === 'javascript') return execFileSync('node', [f('js')]).toString();
  const src = f(lang === 'c' ? 'c' : 'cpp'); const exe = src + '.out';
  execFileSync(lang === 'c' ? 'gcc' : 'g++', ['-std=' + (lang === 'c' ? 'c99' : 'c++17'), '-Wall', '-Werror', '-Wno-unused-variable', '-Wno-unused-but-set-variable', '-o', exe, src, '-lm']);
  return execFileSync(exe).toString();
};

describe('generated code behaves like the simulator', () => {
  for (const [name, prog] of Object.entries(programs)) for (const lang of BUILTIN) {
    it.skipIf(!has(TOOL[lang.id]))(`${name} in ${lang.id}`, () => {
      const want = (runProgram(prog, 5000).at(-1)?.output ?? []).join('\n');
      const g = generate(prog, lang);
      if (name === 'text' && lang.id === 'c' && g.warnings.length) { /* C cannot join text; this program only compares/prints it */ }
      const code = g.lines.map((l) => l.text).join('\n') + '\n';
      let got = ''; try { got = normalizeNewlines(run(lang.id, code)).trimEnd(); } catch (e) { throw new Error(`${(e as Error).message}\n--- code ---\n${code}`); }
      expect(got, code).toBe(want);
    });
  }
});

/* ---- example packs for languages that are not built in: proves the loader and templates are really data-driven ---- */
import { readFileSync } from 'node:fs';
import { validatePack } from '../src/languages/pack';
import { parseCode } from '../src/languages/parser';
const bins: Record<string, string | undefined> = { lua: ['lua5.4', 'lua'].find(has), rust: has('rustc') ? 'rustc' : undefined };
describe('example language packs', () => {
  for (const id of ['lua', 'rust']) {
    const r = validatePack(JSON.parse(readFileSync(`examples/language-packs/${id}.json`, 'utf8')));
    it(`${id} is valid`, () => { expect(r.errors).toEqual([]); });
    const lang = r.pack!;
    for (const name of id === 'lua' ? ['sample', 'firstInNested', 'arith'] : ['sample', 'nested', 'firstInNested', 'arithmetic']) {
      it(`${name} in ${id}: runs like the simulator and reads back`, () => {
        const prog = programs[name]; const g = generate(prog, lang); const code = g.lines.map((l) => l.text).join('\n') + '\n';
        const back = parseCode(code, lang); expect(back.error, code).toBeUndefined();
        const again = generate(back.prog!, lang).lines.map((l) => l.text).join('\n') + '\n'; expect(again).toBe(code);
        if (!bins[id]) return;
        const want = (runProgram(prog, 5000).at(-1)?.output ?? []).join('\n'); const f = join(dir, `x${++id_}.${lang.fileExtension}`); writeFileSync(f, code);
        const got = normalizeNewlines(id === 'lua' ? execFileSync(bins.lua!, [f]).toString() : (execFileSync(bins.rust!, ['-o', f + '.bin', '--edition', '2021', f]), execFileSync(f + '.bin').toString()));
        expect(got.trimEnd(), code).toBe(want);
      });
    }
  }
});
let id_ = 0;
