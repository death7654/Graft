import { it, expect } from 'vitest';
import { sameSnapshot, snapshotOf, type Draft } from '../src/services/drafts';

it('ignores Blockly ids but tracks the active entry, file edits and attachments', () => {
  const draft: Draft = { name: 'test', mode: 'import', language: 'python', active: 0, other: [],
    files: [{ name: 'a', program: [{ id: '1', kind: 'break' }] }, { name: 'b', program: [] }] };
  const baseline = snapshotOf(draft);
  const copy = structuredClone(draft);
  copy.files[0].program[0].id = '2';
  expect(sameSnapshot(baseline, snapshotOf(copy))).toBe(true);
  expect(sameSnapshot(baseline, snapshotOf({ ...copy, active: 1 }))).toBe(false);
  expect(sameSnapshot(baseline, snapshotOf({ ...copy, other: [{ path: 'data.csv', text: '1', reason: '' }] }))).toBe(false);
  expect(sameSnapshot(baseline, snapshotOf({ ...copy, files: copy.files.slice(1) }))).toBe(false);
});
