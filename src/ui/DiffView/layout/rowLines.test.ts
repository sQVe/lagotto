import { expect, test } from 'vitest';

import { linesFrom } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import { compareDocuments } from '../prose/markdown.ts';
import { reconstruct } from '../prose/reconstruct.ts';
import { assignLines } from './rowLines.ts';

interface Row {
  start: number;
  end: number;
  block?: 'ins' | 'del';
  before?: { start: number; end: number };
  changed: boolean;
  lines?: Lines;
}

const linesOf = (rows: Row[], changed: Lines) => {
  assignLines(rows, changed);

  return rows.map(({ lines }) => lines);
};

test('gives each changed line to the paragraph that shows it, and a blank one to the one above', () => {
  const rows: Row[] = [
    { start: 0, end: 1, block: 'ins', changed: true },
    { start: 2, end: 4, block: 'ins', changed: true },
    { start: 5, end: 6, changed: false },
    { start: 6, end: 8, before: { start: 1, end: 3 }, changed: true },
  ];

  expect(linesOf(rows, linesFrom([3], [1, 2, 3, 4, 5, 8]))).toEqual([
    linesFrom([], [1, 2]),
    linesFrom([], [3, 4, 5]),
    undefined,
    linesFrom([3], [8]),
  ]);
});

test('gives no row the lines of an edit that none of them shows', () => {
  const rows: Row[] = [{ start: 0, end: 1, block: 'ins', changed: true }];

  expect(linesOf(rows, linesFrom([4], [1, 5]))).toEqual([linesFrom([], [1])]);
});

test('covers every changed line of a document once', () => {
  const base = '# Title\n\nOne two three.\n\nGone.\n\nEnd.\n';

  const patch = [
    '@@ -1,7 +1,10 @@',
    ' # Title',
    ' ',
    '-One two three.',
    '+One two four.',
    ' ',
    '-Gone.',
    '+- first',
    '+- second',
    '+',
    '+New.',
    ' ',
    ' End.',
    '',
  ].join('\n');

  const rows = compareDocuments(reconstruct(base, [patch]));
  const old = rows.flatMap(({ lines }) => lines?.old ?? []);
  const added = rows.flatMap(({ lines }) => lines?.new ?? []);

  expect({ old, added }).toEqual({
    old: [
      [3, 3],
      [5, 5],
    ],
    added: [
      [3, 3],
      [5, 5],
      [6, 7],
      [8, 8],
    ],
  });
});
