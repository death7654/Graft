import { describe, expect, it } from 'vitest';
import { BUILTIN } from '../src/languages/builtin';
import { generate } from '../src/languages/generator';
import { parseCode } from '../src/languages/parser';
import { validatePack } from '../src/languages/pack';
import type { Expr, Stmt } from '../src/types';

const n = (v: number): Expr => ({ k: 'num', v }); const v = (x: string): Expr => ({ k: 'var', n: x }); const s = (x: string): Expr => ({ k: 'str', v: x });
const bin = (op: string, a: Expr, b: Expr): Expr => ({ k: 'bin', op, a, b });
let id = 0; const I = () => `t${++id}`;
const strip = (ss: Stmt[]): unknown => JSON.parse(JSON.stringify(ss, (k, val) => (k === 'id' ? undefined : val)));

const sample = (): Stmt[] => [
  { id: I(), kind: 'set', name: 'total', value: n(0) },
  { id: I(), kind: 'repeat', times: n(4), body: [
    { id: I(), kind: 'set', name: 'total', value: bin('+', v('total'), n(2)) },
    { id: I(), kind: 'push', name: 'nums', value: v('total') }] },
  { id: I(), kind: 'if', cond: bin('>', v('total'), n(5)), body: [{ id: I(), kind: 'print', value: v('total') }],
    orelse: [{ id: I(), kind: 'if', cond: bin('==', v('total'), n(5)), body: [{ id: I(), kind: 'print', value: n(5) }], orelse: [{ id: I(), kind: 'print', value: n(0) }] }] },
  { id: I(), kind: 'for', name: 'k', from: n(1), to: bin('+', v('total'), n(1)), body: [
    { id: I(), kind: 'if', cond: bin('and', bin('<', v('k'), n(3)), { k: 'not', a: bin('==', v('k'), n(2)) }), body: [{ id: I(), kind: 'continue' }] },
    { id: I(), kind: 'while', cond: bin('<', v('total'), n(100)), body: [{ id: I(), kind: 'change', name: 'total', value: bin('*', bin('-', v('k'), n(1)), bin('-', n(2), v('k'))) }, { id: I(), kind: 'break' }] }] },
  { id: I(), kind: 'print', value: { k: 'len', a: v('nums') } },
  { id: I(), kind: 'print', value: { k: 'idx', a: v('nums'), b: n(0) } },
  { id: I(), kind: 'set', name: 'x', value: bin('-', n(0), n(3)) },
];

describe('built-in packs', () => {
  it('are all valid', () => { expect(BUILTIN.map((p) => p.id)).toEqual(['python', 'c', 'cpp', 'javascript', 'lua']); for (const p of BUILTIN) { const r = validatePack(p); expect(r.errors, p.id).toEqual([]); } });
  for (const lang of BUILTIN) {
    it(`${lang.id}: generate -> parse gives the same program`, () => {
      const prog = sample(); const g = generate(prog, lang);
      const text = g.lines.map((l) => l.text).join('\n');
      const r = parseCode(text, lang);
      expect(r.error, `${text}\n`).toBeUndefined();
      const a = JSON.stringify(strip(r.prog!), null, 1).split('\n'); const b = JSON.stringify(strip(prog), null, 1).split('\n');
      const at = a.findIndex((x, i) => x !== b[i]);
      expect(at < 0 ? 'same' : `${text}\n--- differs near: got ${a.slice(Math.max(0, at - 6), at + 3).join(' ')} | want ${b.slice(Math.max(0, at - 6), at + 3).join(' ')}`).toBe('same');
    });
  }
});

/* Lua has no "+=", so set and change need care to stay different. */
describe('set and change in Lua', () => {
  const lua = BUILTIN.find((p) => p.id === 'lua')!;
  const prog: Stmt[] = [
    { id: 'a', kind: 'set', name: 'x', value: n(10) },
    { id: 'b', kind: 'set', name: 'x', value: bin('+', v('x'), n(2)) },
    { id: 'c', kind: 'change', name: 'x', value: n(2) },
    { id: 'd', kind: 'set', name: 'x', value: bin('-', bin('+', v('x'), n(5)), n(1)) },
    { id: 'e', kind: 'change', name: 'x', value: bin('-', n(3), n(1)) },
    { id: 'f', kind: 'print', value: v('x') },
  ];
  const code = generate(prog, lua).lines.map((l) => l.text).join('\n');
  it('writes them differently and reads both back', () => {
    expect(code).toContain('x = (x + 2)\nx = x + 2\n');
    const back = parseCode(code, lua);
    expect(back.error).toBeUndefined();
    expect(back.prog!.map((s) => s.kind)).toEqual(['set', 'set', 'change', 'set', 'change', 'print']);
    expect(generate(back.prog!, lua).lines.map((l) => l.text).join('\n')).toBe(code);
  });
  it('groups a changed-by value that binds more loosely than +', () => {
    const c = generate([{ id: 'g', kind: 'change', name: 'x', value: bin('<', n(1), n(2)) }], lua).lines.map((l) => l.text).join('\n');
    expect(c).toContain('x = x + (1 < 2)');
  });
  it('keeps a continue block that Lua cannot express', () => {
    const loop: Stmt[] = [{ id: 'w', kind: 'while', cond: v('x'), body: [{ id: 'k', kind: 'continue' }] }];
    const text = generate(loop, lua).lines.map((l) => l.text).join('\n');
    expect(text).toContain('-- unsupported: continue');
    expect(strip(parseCode(text, lua).prog!)).toEqual(strip(loop));
  });
  it('leaves languages with += untouched', () => {
    for (const id of ['python', 'c', 'cpp', 'javascript']) {
      const out = generate(prog, BUILTIN.find((p) => p.id === id)!).lines.map((l) => l.text).join('\n');
      expect(out, id).not.toContain('(x + 2)');
    }
  });
});

describe('built-in pack registration', () => {
  it('loads every file in the packs folder', () => {
    const files = Object.keys(import.meta.glob('../src/languages/packs/*.json'));
    expect(BUILTIN).toHaveLength(files.length);
  });
});
