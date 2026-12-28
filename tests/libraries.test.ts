import { it, expect } from 'vitest';
import { BUILTIN } from '../src/languages/builtin';
import { buildProject } from '../src/languages/project';
import { library } from '../src/languages/libraries';

const build = (id: string, libs: string) => buildProject([{ name: 'main', libs, program: [] }], 0, BUILTIN.find(l => l.id === id)!, 'import');
it('separates Python import aliases and stdlib from pinned requirements', () => {
  const { outputs, warnings } = build('python', 'math, numpy@2.1.0 as np, numpy@2.1.0 as np, import requests, numpy@1.0');
  expect(outputs[0].lines.filter(l => l.text === 'import numpy as np')).toHaveLength(1);
  expect(outputs[1].lines.map(l => l.text)).toEqual(['numpy==2.1.0', 'requests']);
  expect(warnings.join()).toContain('Conflicting versions');
});
it('renders scoped npm dependencies with valid identifiers', () => {
  const { outputs } = build('javascript', '@scope/hello-world@1.2.3, fs');
  expect(outputs[0].lines[0].text).toBe('const hello_world = require("@scope/hello-world");');
  expect(JSON.parse(outputs[1].lines.map(l => l.text).join('\n')).dependencies).toEqual({ '@scope/hello-world': '1.2.3' });
  expect(library('../bad')).toBeUndefined();
});
it('writes Cargo versions without a spurious import', () => {
  const { outputs } = build('rust', 'serde@1.0');
  expect(JSON.stringify(outputs[0])).not.toContain('serde');
  expect(outputs.at(-1)?.lines.at(-1)?.text).toBe('serde = "1.0"');
});
