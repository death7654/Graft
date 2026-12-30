import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BUILTIN } from '../src/languages/builtin';
import { initSyntax } from '../src/languages/syntax';
import { parseCode } from '../src/languages/parser';
import { generate } from '../src/languages/generator';
import { runProgram } from '../src/engine/interpreter';

it('accepts both R arrows, equals and vector indexing', () => {
  const r = BUILTIN.find(p => p.id === 'r')!;
  const parsed = parseCode('5 -> x\ny <- x %/% 2\nz = x %% 2\nprint(y + z)', r);
  expect(parsed.error).toBeUndefined();
  expect(runProgram(parsed.prog!).at(-1)?.output).toEqual(['3']);
  expect(parseCode('print(xs[1])', r).prog?.[0]).toMatchObject({ value: { k: 'idx', b: { v: 0 } } });
  expect(generate(parsed.prog!, r).lines[0].text).toBe('5 -> x');
});

it('keeps C++ class definitions and methods above the entry point', async () => {
  await initSyntax(undefined, { cpp: readFileSync('node_modules/tree-sitter-cpp/tree-sitter-cpp.wasm') });
  const cpp = BUILTIN.find(p => p.id === 'cpp')!;
  const parsed = parseCode('class Counter { public: int count = 0; void increment() { count++; } };\nint main() { Counter counter{}; counter.increment(); }', cpp);
  expect(parsed.prog?.[0]).toMatchObject({ block: 'cpp.class_def' });
  const text = generate(parsed.prog!, cpp).lines.map(l => l.text).join('\n');
  expect(text.indexOf('class Counter')).toBeLessThan(text.indexOf('int main()'));
  for (const fragment of ['public:', 'int count = 0;', 'void increment()', 'count++;', 'counter.increment();']) expect(text).toContain(fragment);
  expect(parseCode(text, cpp).error).toBeUndefined();
});

import { parseFieldArgs, argumentText } from '../src/languages/arguments';
import { setCustomIndex, simLookup } from '../src/languages/customInfo';
it('keeps nested calls, operators and quoted commas in Blockly argument fields', () => {
  const args = parseFieldArgs('double(n - 1), "a,b", nums[i + 1]');
  expect(args.map(x => x.k)).toEqual(['call', 'str', 'idx']);
  expect(parseFieldArgs(args.map(argumentText).join(', '))).toEqual(args);
});
it('simulates common library functions and short circuits', () => {
  const py = BUILTIN[0];
  const prog = parseCode('print(math.sqrt(81))\nprint(abs(-4))\nprint(0 and missing())', py).prog!;
  expect(runProgram(prog).at(-1)?.output).toEqual(['9', '4', '0']);
});
it('loads portable R vectors and Ruby arrays', () => {
  setCustomIndex(BUILTIN);
  for (const [id, code] of [['r', 'nums <- c(5, 4, 3)\nprint(nums[1])'], ['ruby', 'nums = [5, 4, 3]\nputs(nums[0])']]) {
    const pack = BUILTIN.find(l => l.id === id)!;
    const result = parseCode(code, pack);
    expect(result.error).toBeUndefined();
    expect(runProgram(result.prog!, 50, simLookup).at(-1)?.output).toEqual(['5']);
  }
});

it('preserves TypeScript interfaces, aliases and annotated bindings', () => {
  const ts = BUILTIN.find(l => l.id === 'typescript')!;
  const source = 'type Score = number;\ninterface Student {\n  score: Score;\n}\nconst points: Score = 42;\nconsole.log(points);';
  const result = parseCode(source, ts);
  expect(result.error).toBeUndefined();
  expect(generate(result.prog!, ts).lines.map(l => l.text).join('\n')).toBe(source);
  expect(runProgram(result.prog!, 50, simLookup).at(-1)?.output).toEqual(['42']);
});

import { buildProject } from '../src/languages/project';
it('resolves imported class instances to a header and keeps class bodies out of main', () => {
  const cpp = BUILTIN.find(l => l.id === 'cpp')!;
  const files = [
    { name: 'entry', program: parseCode('int main() { Counter counter{}; counter.increment(); }', cpp).prog! },
    { name: 'counter', program: parseCode('class Counter { public: void increment() {} };', cpp).prog! },
  ];
  const { outputs } = buildProject(files, 0, cpp, 'import');
  expect(outputs[0].lines.map(l => l.text)).toContain('#include "counter.h"');
  expect(outputs.find(o => o.name === 'counter.h')?.lines.map(l => l.text)).toContain('class Counter {');
});

it('round trips generated R scalar output and truncating division',()=>{
  const r=BUILTIN.find(pack=>pack.id==='r')!;
  const original=parseCode('print((0 - 20) / 7)\nprint("text")',r);
  const code=generate(original.prog!,r).lines.map(line=>line.text).join('\n');
  expect(code).toContain('trunc(');
  expect(code).toContain('cat(');
  const back=parseCode(code,r);
  expect(back.error).toBeUndefined();
  expect(runProgram(back.prog!).at(-1)?.output).toEqual(['-2','text']);
});
