import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BUILTIN } from '../src/languages/builtin';
import { generate } from '../src/languages/generator';
import { parseCode } from '../src/languages/parser';
import { validatePack } from '../src/languages/pack';
import { runProgram } from '../src/engine/interpreter';
import { setCustomIndex, simLookup } from '../src/languages/customInfo';
import { lint } from '../src/analysis/lint';
import type { Stmt } from '../src/types';

const by = (id: string) => BUILTIN.find((l) => l.id === id)!;
const pack = (f: string) => validatePack(JSON.parse(readFileSync(f, 'utf8'))).pack!;
const lua = pack('examples/language-packs/lua.json');
const text = (g: ReturnType<typeof generate>) => g.lines.map((l) => l.text).join('\n');
const strip = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v)));

describe('custom blocks', () => {
  setCustomIndex([...BUILTIN, lua]);
  it('Lua: container, statement, dotted value and zero-argument value blocks round-trip', () => {
    const prog: Stmt[] = [
      { id: 'a', kind: 'custom', block: 'lua.lua_do', fields: {}, inputs: {}, bodies: { body: [{ id: 'b', kind: 'set', name: 'x', value: { k: 'custom', block: 'lua.lua_floor', fields: {}, inputs: { x: { k: 'num', v: 7 } } } }] } },
      { id: 'c', kind: 'custom', block: 'lua.lua_write', fields: {}, inputs: { value: { k: 'str', v: 'hi' } }, bodies: {} },
      { id: 'd', kind: 'set', name: 't', value: { k: 'custom', block: 'lua.lua_time', fields: {}, inputs: {} } },
    ];
    const code = text(generate(prog, lua));
    expect(code).toContain('math.floor(7)'); expect(code).toContain('io.write("hi")'); expect(code).toContain('os.time()');
    const back = parseCode(code, lua); expect(back.error).toBeUndefined(); expect(strip(back.prog)).toEqual(strip(prog));
  });
  it('simulator prints from print-style blocks and tags the rest as not simulated', () => {
    const prog: Stmt[] = [{ id: 'c', kind: 'custom', block: 'lua.lua_write', fields: {}, inputs: { value: { k: 'str', v: 'hi' } }, bodies: {} }, { id: 'd', kind: 'set', name: 't', value: { k: 'custom', block: 'lua.lua_time', fields: {}, inputs: {} } }];
    const steps = runProgram(prog, 50, simLookup); expect(steps.at(-1)!.output).toEqual(['hi']); expect(steps.length).toBe(2);
  });
  it('C scanf: variable is declared up front and known to lint', () => {
    const c = by('c'); const prog: Stmt[] = [{ id: 'a', kind: 'custom', block: 'c.c_scanf', fields: { name: 'age' }, inputs: {}, bodies: {} }, { id: 'b', kind: 'print', value: { k: 'var', n: 'age' } }];
    const code = text(generate(prog, c)); expect(code).toMatch(/int age;\n\s+scanf\("%d", &age\);/);
    expect(lint(prog).issues.filter((i) => i.sev === 'error')).toEqual([]);
    expect(strip(parseCode(code, c).prog)).toEqual(strip(prog));
  });
  it('imports a block needs are added once to the prelude', () => {
    const c = by('c'); const sq = { k: 'custom' as const, block: 'c.c_sqrt', fields: {}, inputs: { x: { k: 'num' as const, v: 9 } } };
    const code = text(generate([{ id: 'a', kind: 'print', value: sq }, { id: 'b', kind: 'print', value: sq }], c));
    expect(code.match(/#include <math.h>/g)).toHaveLength(1);
  });
  it('a block from another pack is flagged, not silently dropped', () => {
    const g = generate([{ id: 'a', kind: 'custom', block: 'lua.lua_do', fields: {}, inputs: {}, bodies: { body: [] } }], by('python'));
    expect(g.warnings.join()).toMatch(/not available in Python/); expect(text(g)).toContain('unsupported');
  });
});

describe('typing code by hand', () => {
  it('Python: for/range, elif, 2-space indentation', () => {
    const r = parseCode('total = 0\nfor i in range(5):\n  total += i\n  if total > 6:\n    break\n  elif total == 3:\n    print("three")\n  else:\n    print(total)\n', by('python'));
    expect(r.error).toBeUndefined(); const loop = r.prog![1]; expect(loop.kind).toBe('for');
    if (loop.kind === 'for') { const iff = loop.body[1]; expect(iff.kind).toBe('if'); if (iff.kind === 'if') expect(iff.orelse?.[0].kind).toBe('if'); }
  });
  it('Python: an unused loop counter is read back as a repeat block', () => {
    expect(parseCode('for i in range(3):\n    print(1)\n', by('python')).prog![0].kind).toBe('for'); // python repeat uses "_" only
    expect(parseCode('for _ in range(3):\n    print(1)\n', by('python')).prog![0].kind).toBe('repeat');
  });
  it('C: hand-written program with a full main()', () => {
    const src = '#include <stdio.h>\n\nint main(void) {\n  int n = 3;\n  for (int i = 0; i < n; i++) {\n    if (i % 2 == 0) {\n      printf("%d\\n", i);\n    } else if (i == 1) {\n      continue;\n    }\n  }\n  return 0;\n}\n';
    const r = parseCode(src, by('c')); expect(r.error).toBeUndefined(); expect(r.prog!.map((s) => s.kind)).toEqual(['set', 'for']); // the loop body reads i, so it stays a for block
  });
  it('C++: cout with endl, cin, vector push_back', () => {
    const r = parseCode('#include <iostream>\nint main() {\n    std::vector<int> v;\n    int x;\n    std::cin >> x;\n    v.push_back(x);\n    std::cout << x << std::endl;\n    return 0;\n}\n', by('cpp'));
    expect(r.error).toBeUndefined(); expect(r.prog!.map((s) => s.kind)).toEqual(['custom', 'push', 'print']);
  });
  it('reports the line of anything it cannot read', () => {
    const r = parseCode('x = 1\nwhile True print(x)\n', by('python')); expect(r.error?.line).toBe(2);
  });
});

describe('pack validation explains problems', () => {
  const bad = (mut: (p: Record<string, any>) => void) => { const p = JSON.parse(JSON.stringify(by('python'))); mut(p); return validatePack(p); };
  it('unknown block in a category', () => expect(bad((p) => p.categories[0].blocks.push('nope')).errors.join()).toMatch(/categories\[0\].blocks: unknown block "nope"/));
  it('placeholder missing from a custom block message', () => expect(bad((p) => { p.customBlocks[0].message = 'ask'; }).errors.join()).toMatch(/\{prompt\} must appear exactly once/));
  it('template for a statement that does not exist', () => expect(bad((p) => { p.templates.goto = { open: 'x' }; }).errors.join()).toMatch(/unknown statement "goto"/));
  it('not an object, not JSON-shaped', () => { expect(validatePack(42).errors.length).toBe(1); expect(validatePack({}).errors.length).toBeGreaterThan(3); });
  it('warns when a block cannot be read back', () => expect(bad((p) => { p.customBlocks[0].code.open = 'x = input({prompt})'; }).warnings.join()).toMatch(/generate-only/));
});
