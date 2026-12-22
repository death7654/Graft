import { describe, expect, it } from 'vitest';
import { runProgram } from '../src/engine/interpreter';
import { BUILTIN } from '../src/languages/builtin';
import { generate } from '../src/languages/generator';
import { parseCode } from '../src/languages/parser';

describe('Python user-defined functions', () => {
  const python = BUILTIN.find((p) => p.id === 'python')!;
  it('parses and executes definitions, calls, parameters, returns and local scope', () => {
    const code = `x = 10\ndef add(a, b):\n    result = a + b\n    return result\nprint(add(5, 3))\ndef greet():\n    print("Hello")\ngreet()`;
    const parsed = parseCode(code, python);
    expect(parsed.error).toBeUndefined();
    const steps = runProgram(parsed.prog!);
    expect(steps.at(-1)?.output).toEqual(['8', 'Hello']);
    expect(steps.at(-1)?.memory.variables.find((v) => v.name === 'x')?.value).toBe('10');
  });
  it('parses print statements inside function bodies as built-ins, not UDF calls', () => {
    const parsed = parseCode(`def greet():\n    print(\"Hello\")\ngreet()`, python);
    expect(parsed.error).toBeUndefined();
    expect(parsed.prog?.[0]).toMatchObject({ kind: 'function', body: [{ kind: 'print' }] });
    expect(runProgram(parsed.prog!).at(-1)?.output).toEqual(['Hello']);
  });
  it('parses a top-level print statement as a built-in statement', () => {
    const parsed = parseCode(`print(\"Hello\")`, python);
    expect(parsed.error).toBeUndefined();
    expect(parsed.prog?.[0]?.kind).toBe('print');
  });
  it('generates Python def, return and calls from the neutral AST', () => {
    const parsed = parseCode(`def double(x):\n    return x * 2\nprint(double(4))`, python);
    expect(parsed.error).toBeUndefined();
    const code = generate(parsed.prog!, python).lines.map((x) => x.text).join('\n');
    expect(code).toContain('def double(x):');
    expect(code).toContain('return x * 2');
    expect(code).toContain('print(double(4))');
  });
});
