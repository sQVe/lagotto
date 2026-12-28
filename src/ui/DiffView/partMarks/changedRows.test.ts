import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { addLines, linesFrom } from '../../../core/lineRanges.ts';
import {
  lastChangedRow,
  linesBetween,
  linesOn,
  newLineAt,
  rangesBetween,
  readRows,
  selectedRows,
} from './changedRows.ts';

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

test.for([
  ['an unchanged line', page, 10, 20],
  ['a changed line', page, 11, 21],
  ['a removed line past the added ones', page, 12, 21],
  ['a removed line', '@@ -4,4 +4,2 @@\n a\n-b\n-c\n d\n', 6, 5],
  ['a removed line at the end', '@@ -4,2 +4 @@\n a\n-b\n', 5, 5],
  ['a line beside its new version', '@@ -4,2 +4,2 @@\n-a\n-b\n+c\n+d\n', 5, 5],
  ['a removed line with only removed ones', '@@ -4,2 +3,0 @@\n-a\n-b\n', 4, undefined],
] as const)('knows where %s is now', ([, text, old, now]) => {
  const start = page.slice(0, page.indexOf('@@'));
  const written = text.startsWith('@@') ? start + text : text;

  for (const layout of ['split', 'unified'] as const) {
    const rows = rowsOf(written, layout);
    const line = rows.find((row) => row.old === old);

    expect(line && newLineAt(rows, line)).toBe(now);
  }
});

test('finds the lowest changed row, and an unchanged one that a comment is about', () => {
  expect(lastChangedRow(rowsOf(page, 'unified'), 0, 5)).toBe(3);
  expect(lastChangedRow(rowsOf(page, 'split'), 0, 4)).toBe(2);
  expect(lastChangedRow(rowsOf(page, 'split'), 0, 4, [[22, 22]])).toBe(3);
  expect(lastChangedRow(rowsOf(page, 'split'), 0, 1)).toBeUndefined();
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

test('a selection from the end of a line with a Windows line ending leaves that line out', () => {
  const windows = page.replaceAll('\n+new one\n same\n', '\n+new one\r\n same\r\n');

  expect(selectedRows(rowsOf(windows, 'split'), 'right', edge(1, 7), edge(2, 4))).toEqual([3, 4]);
});

test('a header that looks like a hunk does not start one', () => {
  expect(rowsOf('diff --git a/@@ b/@@\nBinary files differ\n', 'split')).toEqual([]);
});

/** The lines that a selection in one version marks on a page. */
const marked = (
  rows: ReturnType<typeof rowsOf>,
  side: 'left' | 'right',
  first?: ReturnType<typeof edge>,
  last?: ReturnType<typeof edge>,
) => linesBetween(linesOn(rows, side), ...selectedRows(rows, side, first, last));

test('marks only the version that is selected, also where both have a line on a row', () => {
  const rows = rowsOf(page, 'split');

  expect(marked(rows, 'right', edge(1, 0), edge(1, 7))).toEqual(linesFrom([], [21]));
  expect(marked(rows, 'left', edge(1, 0), edge(1, 7))).toEqual(linesFrom([11], []));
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

  const all = [edge(1, 0), edge(2, 3)] as const;

  expect(marked(rowsOf(moved, 'unified'), 'right', ...all)).toEqual(linesFrom([], [2, 3]));
  expect(marked(rowsOf(moved, 'split'), 'right', ...all)).toEqual(linesFrom([], [2, 3]));
  expect(linesBetween(rowsOf(moved, 'split'), 1, 2)).toEqual(linesFrom([], [2]));
  expect(linesBetween(rowsOf(moved, 'split'), 2, 3)).toEqual(linesFrom([2], [3]));
});

test('a page in the middle of a selection marks nothing where only the other version has lines', () => {
  const gone = '--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +0,0 @@\n-one\n-two\n';
  const rows = rowsOf(gone, 'split');

  expect(marked(rows, 'right')).toEqual(linesFrom([], []));
  expect(marked(rows, 'left')).toEqual(linesFrom([1, 2], []));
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

test('leaves out a version without lines in a change over two pages, but not over more', () => {
  const start = rowsOf('--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n before\n+one\n', 'split');
  const end = rowsOf('--- a/a.ts\n+++ b/a.ts\n@@ -2 +3,2 @@\n+two\n after\n', 'split');
  const first = { page: 7, rows: start, from: 1 };

  expect(linesOfRanges(rangesBetween(first, { page: 8, rows: end, to: 1 }))).toEqual([
    ['right', 7, 1, 8, 0],
  ]);

  expect(linesOfRanges(rangesBetween(first, { page: 9, rows: end, to: 1 }))).toEqual([
    ['left', 7, 1, 9, -1],
    ['right', 7, 1, 9, 0],
  ]);
});

test('marks every changed line of a change over several pages', () => {
  const removed = rowsOf('--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1 @@\n before\n-old\n', 'unified');
  const added = rowsOf('--- a/a.ts\n+++ b/a.ts\n@@ -3 +2,2 @@\n+new\n after\n', 'unified');

  const ranges = rangesBetween(
    { page: 1, rows: removed, from: 1 },
    { page: 2, rows: added, to: 1 },
  );

  const all = ranges.flatMap(({ side, first, last }) => [
    marked(removed, side, first),
    marked(added, side, undefined, last),
  ]);

  expect(addLines(...all)).toEqual(linesFrom([2], [2]));
});

test('a change ends at its lowest row, also when more lines are removed than added', () => {
  const uneven = ['--- a/a.ts', '+++ b/a.ts', '@@ -1,4 +1,2 @@', '-a', '-b', '-c', '+d', ' e', ''];
  const rows = rowsOf(uneven.join('\n'), 'split');

  expect(lastChangedRow(rows, 0, Infinity)).toBe(2);
  expect(lastChangedRow(rows, 3, Infinity)).toBeUndefined();
});

test('takes the unchanged lines that a comment is about, by their new numbers', () => {
  for (const layout of ['split', 'unified'] as const) {
    const rows = rowsOf(page, layout);

    expect(linesBetween(rows, 0, 9, [[22, 22]])).toEqual(linesFrom([11, 12], [21, 22, 23]));
    expect(linesBetween(rows, 0, 1, [[20, 22]])).toEqual(linesFrom([], [20]));
  }
});

test('finds the line beside an edit after a deletion above several pairs', () => {
  const patch = [
    page.slice(0, page.indexOf('@@')) + '@@ -1,3 +1,2 @@',
    '-gone',
    '-const apple = fruit.apple();',
    '-const orange = fruit.orange();',
    '+const apple = fruit.apple(1);',
    '+const orange = fruit.orange(2);',
    '',
  ].join('\n');

  const rows = rowsOf(patch, 'split');
  const apple = rows.find((line) => line.old === 2);

  expect(apple && newLineAt(rows, apple)).toBe(1);
});
