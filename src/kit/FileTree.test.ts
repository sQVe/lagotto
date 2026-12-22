import { expect, test } from 'vitest';

import { describeFolder, describeRow } from './FileTree.ts';

const file = { path: 'a.ts', group: 'Code', status: 'M', kind: 'change', label: 'Modified' };

test.for([
  [{ additions: 12, deletions: 1 }, '+12', '−1', 'Modified, 12 lines added, 1 line removed'],
  [{ additions: 0, deletions: 3 }, '', '−3', 'Modified, 3 lines removed'],
  [{ additions: 0, deletions: 0 }, '', '', 'Modified'],
] as const)('a row says how much its file changed', ([lines, added, removed, title]) => {
  expect(describeRow({ ...file, ...lines })).toMatchObject({ added, removed, title });
});

test.for([
  ['M', ''],
  ['A', 'A'],
  ['R', 'R'],
] as const)('a row with status %s shows “%s”', ([status, shown]) => {
  const lines = { additions: 1, deletions: 0 };

  expect(describeRow({ ...file, ...lines, status }).status).toBe(shown);
});

test('a closed folder says what it hides, and whether the current file is in it', () => {
  expect(describeFolder(1, false)).toEqual({ text: '1 file', title: '1 file' });

  expect(describeFolder(23, true)).toEqual({
    text: '23 files',
    title: '23 files, including the current file',
  });
});
