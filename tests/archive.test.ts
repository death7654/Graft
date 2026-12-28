import { it, expect } from 'vitest';
import { projectZip } from '../src/services/archive';
import { spawnSync } from 'node:child_process';

it('refuses unsafe or colliding paths', () => {
  expect(() => projectZip([['../bad', '']])).toThrow();
  expect(() => projectZip([['Main.c', ''], ['main.c', '']])).toThrow();
});

const python = ['python', 'python3'].find(x => spawnSync(x, ['--version']).status === 0);
it.skipIf(!python)('round trips nested UTF-8 files through a standard ZIP reader', async () => {
  const blob = projectZip([['project.json', '{}'], ['src/\u03b1.R', '42 -> x'], ['empty', '']]);
  const result = spawnSync(python!, ['-c', 'import sys,zipfile,io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; assert z.read("src/\\u03b1.R")==b"42 -> x"; assert len(z.namelist())==3'], { input: Buffer.from(await blob.arrayBuffer()) });
  expect(result.status, result.stderr.toString()).toBe(0);
});

import { sourceTree } from '../src/languages/sourceTree';
it('recreates relative paths for original projects with nested packages', () => {
  const files = [{ name: 'main', program: [], original: { path: 'repo/app/main.py', text: 'print(1)' } }];
  const other = [{ path: 'repo/data/table.csv', text: '1', reason: 'dataset' }];
  expect(sourceTree(files, other).map(f => f.path)).toEqual(['app/main.py', 'data/table.csv']);
  expect(() => sourceTree(files, other.concat(other))).toThrow();
});
