import { describe, expect, it } from 'vitest';
import { BUILTIN } from '../src/languages/builtin';
import { parseCode } from '../src/languages/parser';
import { buildProject, type SourceFile } from '../src/languages/project';
const python = BUILTIN.find(p => p.id === 'python')!;
function file(name: string, code: string): SourceFile {
  const result = parseCode(code, python);
  if (result.error) throw new Error(result.error.msg);
  return { name, program: result.prog! };
}
describe('project module discovery', () => {
  it('follows transitive imports once, including cycles', () => {
    const files = [file('entry', 'alpha()'), file('alpha', 'def alpha():\n    beta()'), file('beta', 'def beta():\n    alpha()'), file('unused', 'def unused():\n    print(1)')];
    const result = buildProject(files, 0, python, 'import');
    expect(result.outputs.map(o => o.name)).toEqual(['main.py', 'alpha.py', 'beta.py', 'requirements.txt']);
    expect(result.outputs[0].lines.map(l => l.text).join('\n')).toContain('from alpha import alpha');
    expect(result.outputs[1].lines.map(l => l.text).join('\n')).toContain('from beta import beta');
  });
  it('does not import a function shadowed by a local definition', () => {
    const files = [file('entry', 'def alpha():\n    print(1)\nalpha()'), file('external', 'def alpha():\n    print(2)')];
    expect(buildProject(files, 0, python, 'import').outputs.map(o => o.name)).toEqual(['main.py', 'requirements.txt']);
  });
  it('only emits reachable modules in a large project', () => {
    const files = [file('entry', 'target()'), ...Array.from({ length: 500 }, (_, i) => file(`unused${i}`, `def unused${i}():\n    print(1)`)), file('target', 'def target():\n    print(2)')];
    expect(buildProject(files, 0, python, 'import').outputs.map(o => o.name)).toEqual(['main.py', 'target.py', 'requirements.txt']);
  });
});