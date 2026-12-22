import { expect, test } from 'vitest';

import { describeRow } from './FileTree.ts';

const file = { path: 'a.ts', group: 'Code', status: 'M', kind: 'change', label: 'Modified' };

test.for([
  [{ additions: 12, deletions: 1 }, '+12 −1', 'Modified, 12 lines added, 1 line removed'],
  [{ additions: 0, deletions: 3 }, '−3', 'Modified, 3 lines removed'],
  [{ additions: 0, deletions: 0 }, '', 'Modified'],
] as const)('a row says how much its file changed', ([lines, counts, title]) => {
  expect(describeRow({ ...file, ...lines })).toEqual({ counts, status: 'M', title });
});
