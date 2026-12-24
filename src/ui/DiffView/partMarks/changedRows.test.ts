import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { addLines, linesFrom } from '../../../core/lineRanges.ts';
import { linesBetween, rangesBetween, readRows, selectedRows } from './changedRows.ts';

const page = [
  'diff --git a/a.ts b/a.ts',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -10,5 +20,6 @@',
  ' same',
  '-old one',
  '-old two',
  '+new one',
  ' same',
  '+more',
  '\\ No newline at end of file',
  '',
].join('\n');

const rowsOf = (text: string, layout: 'split' | 'unified') =>
  readRows(parsePatchFiles(text)[0]?.files[0] ?? null, layout);

const drawn = (layout: 'split' | 'unified') =>
  rowsOf(page, layout).map(({ row, old, new: next }) => [row, old, next]);

test('reads the numbers of each line, and the row it is drawn in', () => {
  expect(drawn('unified')).toEqual([
    [0, 10, 20],
    [1, 11, undefined],
    [2, 12, undefined],
    [3, undefined, 21],
    [4, 13, 22],
    [5, undefined, 23],
  ]);

  const rows = drawn('split').map(([row]) => row);

  expect(rows).toEqual([0, 1, 2, 1, 3, 4]);
});

test('takes the changed lines of both versions on some rows', () => {
  expect(linesBetween(rowsOf(page, 'split'), 1, 2)).toEqual(linesFrom([11], [21]));
  expect(linesBetween(rowsOf(page, 'unified'), 1, 2)).toEqual(linesFrom([11], []));
  expect(linesBetween(rowsOf(page, 'split'), 0, 1)).toEqual(linesFrom([], []));
});

const edge = (line: number, offset: number) => ({ line, offset });

test.for([
  ['one character', edge(1, 1), edge(1, 2), [1, 2]],
  ['a whole line and the start of the next one', edge(1, 0), edge(2, 0), [1, 2]],
  ['the end of a line and all of the next one', edge(1, 7), edge(2, 4), [3, 4]],
  ['a part of three lines', edge(1, 3), edge(3, 1), [1, 5]],
  ['from an earlier page', undefined, edge(1, 2), [0, 2]],
  ['on to a later page', edge(2, 0), undefined, [3, Infinity]],
  ['all of a page between two others', undefined, undefined, [0, Infinity]],
] as const)('selecting %s touches the rows %j', ([, first, last, rows]) => {
  expect(selectedRows(rowsOf(page, 'split'), 'right', first, last)).toEqual(rows);
});

test('a header that looks like a hunk does not start one', () => {
  expect(rowsOf('diff --git a/@@ b/@@\nBinary files differ\n', 'split')).toEqual([]);
});

test('follows the order on screen, where lines that look alike are side by side', () => {
  const moved = [
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1,2 +1,3 @@',
    ' same',
    '-job.started = Date.now();',
    '+log.info("Started");',
    '+job.started = clock.now();',
    '',
  ].join('\n');

  const all = selectedRows(rowsOf(moved, 'unified'), 'right', edge(1, 0), edge(2, 3));

  expect(linesBetween(rowsOf(moved, 'unified'), ...all)).toEqual(linesFrom([2], [2, 3]));

  const second = selectedRows(rowsOf(moved, 'split'), 'right', edge(2, 0), edge(2, 3));

  expect(linesBetween(rowsOf(moved, 'split'), ...second)).toEqual(linesFrom([2], [3]));
});

test('a page in the middle of a selection counts where only the other version has lines', () => {
  const gone = '--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +0,0 @@\n-one\n-two\n';
  const rows = rowsOf(gone, 'split');

  expect(linesBetween(rows, ...selectedRows(rows, 'right', undefined, undefined))).toEqual(
    linesFrom([1, 2], []),
  );
});

const linesOfRanges = (ranges: ReturnType<typeof rangesBetween>) =>
  ranges.map(({ side, first, last }) => [side, first.page, first.line, last.page, last.line]);

test('finds the lines of a change in both versions, with the unchanged ones between', () => {
  const rows = rowsOf(page, 'split');

  expect(
    linesOfRanges(rangesBetween({ page: 7, rows, from: 1 }, { page: 7, rows, to: 5 })),
  ).toEqual([
    ['left', 7, 1, 7, 3],
    ['right', 7, 1, 7, 3],
  ]);
});

test('leaves out a version without lines in a change', () => {
  const rows = rowsOf(page, 'split');

  expect(
    linesOfRanges(rangesBetween({ page: 7, rows, from: 4 }, { page: 7, rows, to: 5 })),
  ).toEqual([['right', 7, 3, 7, 3]]);
});

test('marks every changed line of a change over several pages', () => {
  const removed = rowsOf('--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1 @@\n before\n-old\n', 'unified');
  const added = rowsOf('--- a/a.ts\n+++ b/a.ts\n@@ -3 +2,2 @@\n+new\n after\n', 'unified');

  const ranges = rangesBetween(
    { page: 1, rows: removed, from: 1 },
    { page: 2, rows: added, to: 1 },
  );

  const marked = ranges.flatMap(({ side, first, last }) => [
    linesBetween(removed, ...selectedRows(removed, side, first, undefined)),
    linesBetween(added, ...selectedRows(added, side, undefined, last)),
  ]);

  expect(addLines(...marked)).toEqual(linesFrom([2], [2]));
});
