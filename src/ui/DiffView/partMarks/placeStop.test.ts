import { expect, test } from 'vitest';

import { placeStop } from './placeStop.ts';

const file = {
  path: 'a.ts',
  first: 0,
  pages: [4],
  label: 'Modified',
  kind: 'change',
  additions: 1,
  deletions: 1,
  pageStarts: [[10, 10]],
};

const block = { top: 0, height: 80, file, index: 0, page: 0, rows: 4 };

/** One unchanged line, one line that changed, and one more unchanged line. */
const diff = {
  deletionLines: ['a', 'old', 'c'],
  additionLines: ['a', 'new', 'c'],
  hunks: [
    {
      deletionStart: 10,
      additionStart: 10,
      hunkContent: [
        { type: 'context', lines: 1, deletionLineIndex: 0, additionLineIndex: 0 },
        { type: 'change', deletions: 1, additions: 1, deletionLineIndex: 1, additionLineIndex: 1 },
        { type: 'context', lines: 1, deletionLineIndex: 2, additionLineIndex: 2 },
      ],
    },
  ],
};

const parts = {
  blocks: () => [block],
  layout: () => 'unified',
  gaps: {},
  cache: { load: () => Promise.resolve('') },
  diffOf: () => diff,
  stops: { at: ({ row }: { readonly row: number }) => ({ block, row }) },
};

// SAFETY: Without hidden lines, finding a change uses only these parts.
const find = placeStop(parts as unknown as Parameters<typeof placeStop>[0]);

test.for([
  ['an added line', { side: 'right', line: 11 }, 2],
  ['a removed line', { side: 'left', line: 11 }, 1],
  ['an unchanged line', { side: 'right', line: 10 }, undefined],
  ['a line past the end', { side: 'right', line: 99 }, undefined],
] as const)('finds the change of %s', async ([, spot, row]) => {
  const stop = await find(0, spot);

  expect(stop?.row).toBe(row);
});
