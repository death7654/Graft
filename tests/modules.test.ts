import { describe, it, expect } from 'vitest';
import {cleanupNativeFixture,nativeTool,rustCompileMs} from './nativeTools';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { BUILTIN } from '../src/languages/builtin';
import { validatePack } from '../src/languages/pack';
import { parseCode } from '../src/languages/parser';
import { importInBatches, importProject, languageIndex, readable } from '../src/languages/importProject';
import { buildProject, resolveModules } from '../src/languages/project';

const pack = (id: string) => BUILTIN.find(l => l.id === id)!;
const py = pack('python');
const file = (name: string, code: string, libs = '') => ({ name, program: parseCode(code, py).prog!, libs });
const project = () => [
  file('entry', 'print(double(3))'),
  file('math-tools', 'def double(x):\n    return plus(x, x)'),
  file('math_tools', 'def plus(x, y):\n    return x + y'),
  file('unused', 'def dead():\n    print(0)', 'unused_dep'),
];

describe('module graph', () => {
  it('disambiguates normalized paths, ignores unreachable dependencies and shares copy scope', () => {
    const files = project();
    const result = buildProject(files, 0, py, 'import');
    expect(result.outputs.map(o => o.name)).toEqual(['main.py', 'math_tools.py', 'math_tools_3.py', 'requirements.txt']);
    expect(JSON.stringify(result.outputs)).not.toContain('unused_dep');
    const copy = buildProject(files, 0, py, 'copy');
    expect(copy.outputs).toHaveLength(2);
    expect(copy.outputs[0].lines.map(l => l.text).join('\n')).toContain('def plus');
    expect(JSON.stringify(copy)).not.toContain('dead');
  });
  it('chooses one provider and diagnoses ambiguity and cycles', () => {
    const graph = resolveModules([file('entry','a()'), file('one','def a():\n    b()'), file('two','def a():\n    print(0)'), file('b','def b():\n    a()')], 0);
    expect(graph.queue.map(f => f.name)).toEqual(['entry', 'one', 'b']);
    expect([...graph.warnings, ...graph.importWarnings].join(' ')).toMatch(/Multiple.*Circular/);
  });
  it('generates a deep reachable project without recursive graph traversal', () => {
    const files = [file('main', 'f0()'), ...Array.from({ length: 3000 }, (_, i) =>
      file('m' + i, 'def f' + i + '():\n    ' + (i === 2999 ? 'print(1)' : 'f' + (i + 1) + '()')))];
    expect(buildProject(files, 0, py, 'import').outputs).toHaveLength(3002);
  });
});

it('uses installed suffixes, supports repeated basenames and retains large source as text', async () => {
  const custom = validatePack({ ...py, id: 'extra', syntax: { grammar: 'new_grammar' }, fileExtension: 'xyz', extensions: ['xy'] }).pack!;
  const index = languageIndex([custom]);
  expect(readable('folder/file.XY', 100, index)).toBe(true);
  expect(readable('folder/node_modules/file.xy', 100, index)).toBe(false);
  const picked = Array.from({ length: 1000 }, (_, i) => ({ path: i + '/same.xy', text: 'print(1)' }));
  picked.push({ path: 'big.xyz', text: 'x'.repeat(500001) });
  const result = await importInBatches(picked, [py, custom]);
  expect(result?.language).toBe('extra');
  expect(result?.files[999].name).toBe('same_1000');
  expect(result?.other[0].text).toHaveLength(500001);
  expect(importProject(picked.slice(0, 1), [custom])?.files[0].program[0].kind).toBe('print');
  expect(validatePack({ ...custom, extensions: [12], modules: {} }).errors).toHaveLength(2);
});

for (const id of ['javascript','typescript','python','rust','ruby','lua']) {
  const cmd=nativeTool(id);
  it.skipIf(!cmd)('executes transitive modules in ' + id, {timeout:id==='rust'?rustCompileMs+30000:40000}, ({onTestFinished}) => {
    const dir = mkdtempSync(join(tmpdir(), 'graft-modules-'));
    onTestFinished(()=>cleanupNativeFixture(dir));
    const { outputs } = buildProject(project(), 0, pack(id), 'import');
    for (const o of outputs) {
      const path = join(dir, o.name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, o.lines.map(l => l.text).join('\n'));
    }
    const bin = join(dir, 'test.exe');
    const options={cwd:dir,timeout:15000};
    if (id === 'rust') execFileSync(cmd!, ['--edition=2021', outputs[0].name, '-o', bin], {...options,timeout:rustCompileMs});
    const output = id === 'rust' ? execFileSync(bin,[],options) : execFileSync(cmd!, [outputs[0].name], options);
    expect(output.toString().trim()).toBe('6');
  });
}

it('handles a wide entry without adding sibling imports to its dependencies', () => {
  const modules = Array.from({ length: 1000 }, (_, n) => file('mod' + n, 'def f' + n + '():\n    print(1)'));
  const entry = file('main', modules.map((_, n) => 'f' + n + '()').join('\n'));
  const { outputs } = buildProject([entry, ...modules], 0, py, 'import');
  expect(outputs).toHaveLength(1002);
  expect(outputs[0].lines.filter(l => l.text.startsWith('from '))).toHaveLength(1000);
  expect(outputs[500].lines[0].text).toBe('def f499():');
});

import { entryOf } from '../src/languages/project';
it('keeps a pinned build entry while editing another module', () => {
  const files = project();
  expect(entryOf(files, 2)).toBe(2);
  const pinned = files.map((f, i) => ({ ...f, entry: i === 0 }));
  expect(entryOf(pinned, 2)).toBe(0);
  expect(buildProject(pinned, entryOf(pinned, 2), py, 'import').outputs).toHaveLength(4);
});
