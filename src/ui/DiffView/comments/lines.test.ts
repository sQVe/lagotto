import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { linesFrom } from '../../../core/lineRanges.ts';
import { readRows } from '../partMarks/changedRows.ts';
import { aboutDeleted, coverSelection, describeLines, placeOn, stretchOn } from './lines.ts';
import type { After, SelectedPage } from './lines.ts';

const rowsOf = (hunk: string) =>
  readRows(
    parsePatchFiles(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n${hunk}`)[0]?.files[0] ??
      null,
    'split',
  );

/** Old 10–13 and new 20–23: same, old one, old two, new one, same, more. */
const rows = rowsOf('@@ -10,4 +20,4 @@\n same\n-old one\n-old two\n+new one\n same\n+more\n');
const next = rowsOf('@@ -40,1 +50,2 @@\n below\n+last\n');

const edge = (line: number, offset: number) => ({ line, offset });
const right = (part: Partial<SelectedPage>): SelectedPage => ({ rows, side: 'right', ...part });

const whole = (line: number, to = line) => ({ first: edge(line, 0), last: edge(to, Infinity) });

test('a selection of whole lines is about those lines', () => {
  expect(coverSelection([right(whole(0, 1))], false)).toEqual({
    lines: linesFrom([], [20, 21]),
    under: 'new',
  });
});

test('a selection on both sides counts an unchanged line once, as new', () => {
  const left: SelectedPage = { rows, side: 'left', ...whole(0, 2) };

  expect(coverSelection([left, right(whole(0, 1))], false)).toEqual({
    lines: linesFrom([11, 12], [20, 21]),
    under: 'new',
  });
});

test('an unchanged line keeps its side, except in a file without whitespace changes', () => {
  const left: SelectedPage = { rows, side: 'left', ...whole(0) };

  expect(coverSelection([left], false)).toEqual({ lines: linesFrom([10], []), under: 'old' });
  expect(coverSelection([left], true)).toEqual({ lines: linesFrom([], [20]), under: 'new' });
});

test.for([
  ['a word', edge(1, 4), edge(1, 7), [21], [4, 7]],
  ['the end of a line and the start of the next one', edge(1, 4), edge(2, 2), [21, 22], [4, 2]],
  ['a whole line up to the start of the next one', edge(1, 0), edge(2, 0), [21], undefined],
  ['nothing of the first line and a part of the next one', edge(0, 4), edge(1, 3), [21], [0, 3]],
  ['a part of a line up to the start of the next one', edge(1, 4), edge(2, 0), [21], [4, 7]],
] as const)('keeps what was selected: %s', ([, first, last, lines, characters]) => {
  expect(coverSelection([right({ first, last })], false)).toEqual({
    lines: linesFrom([], lines),
    under: 'new',
    ...(characters ? { characters } : {}),
  });
});

const indented = rowsOf('@@ -0,0 +1,3 @@\n+  one();\n+  two(); \n+  three();\n');

test.for([
  ['one line', edge(0, 2), edge(0, 8), [1], undefined],
  ['several lines', edge(0, 2), edge(1, 8), [1, 2], undefined],
  ['all but the first letter', edge(0, 3), edge(1, 8), [1, 2], [3, 8]],
  ['all but the last letter', edge(0, 2), edge(1, 7), [1, 2], [2, 7]],
] as const)('all the text of lines is those lines: %s', ([, first, last, lines, characters]) => {
  expect(coverSelection([right({ rows: indented, first, last })], false)).toEqual({
    lines: linesFrom([], lines),
    under: 'new',
    ...(characters ? { characters } : {}),
  });
});

test('keeps the characters of a selection that goes on to the next page', () => {
  const pages = [right({ first: edge(3, 2) }), right({ rows: next, last: edge(0, 3) })];

  expect(coverSelection(pages, false)).toEqual({
    lines: linesFrom([], [23, 50]),
    under: 'new',
    characters: [2, 3],
  });
});

test('a selection that stops before the first character of a page ends on the page before', () => {
  const pages = [right({ first: edge(3, 2) }), right({ rows: next, last: edge(0, 0) })];

  expect(coverSelection(pages, false)).toEqual({
    lines: linesFrom([], [23]),
    under: 'new',
    characters: [2, 4],
  });
});

test('separate selections are about whole lines', () => {
  const pages = [
    right({ first: edge(0, 1), last: edge(0, 3) }),
    right({ first: edge(3, 1), last: edge(3, 3) }),
  ];

  expect(coverSelection(pages, false)).toEqual({ lines: linesFrom([], [20, 23]), under: 'new' });
});

test('a selection without lines is about nothing', () => {
  expect(coverSelection([], false)).toBeUndefined();
});

const on = (version: 'old' | 'new', line: number) => ({
  lines: version === 'old' ? linesFrom([line], []) : linesFrom([], [line]),
  under: version,
});

const hidden: After = { old: [14, 39], new: [24, 49] };

test.for([
  ['under its own line', 'new', 21, false, 'page', { version: 'new', line: 21 }],
  ['not on a page with other lines', 'new', 50, false, 'page', undefined],
  [
    'at the last line above when it is hidden below',
    'new',
    30,
    false,
    hidden,
    { version: 'new', line: 23 },
  ],
  [
    'at the first line when it is hidden above the first page',
    'old',
    3,
    true,
    hidden,
    { version: 'old', line: 10 },
  ],
  ['nowhere when it is above a later page', 'old', 3, false, hidden, undefined],
  [
    'at the last line when it is past the end',
    'new',
    90,
    false,
    'end',
    { version: 'new', line: 23 },
  ],
] as const)('puts a comment %s', ([, version, line, isFirst, after, place]) => {
  expect(placeOn(rows, on(version, line), { isFirst, after })).toEqual(place);
});

test('puts a comment on a line that the page has no version of under the other version', () => {
  const added = rowsOf('@@ -5,0 +6,2 @@\n+one\n+two\n');
  const after: After = { old: [6, 9], new: [8, 11] };

  expect(placeOn(added, on('old', 7), { isFirst: false, after })).toEqual({
    version: 'new',
    line: 7,
  });
});

const onlyRemoved = rowsOf('@@ -51,2 +50,0 @@\n-one\n-two\n');
const onlyAdded = rowsOf('@@ -50,0 +51,2 @@\n+one\n+two\n');

test.for([
  ['an added line', 'new', onlyRemoved],
  ['a removed line', 'old', onlyAdded],
] as const)(
  'leaves a comment on %s to a later page when the first has only lines of the other version',
  ([, version, page]) => {
    const around = { isFirst: true, after: 'page' } as const;

    expect(placeOn(page, on(version, 250), around)).toBeUndefined();
  },
);

test('puts a comment on a line hidden above the first page there, whatever version it has', () => {
  const around = { isFirst: true, before: { old: [1, 50], new: [1, 50] }, after: 'page' } as const;

  expect(placeOn(onlyRemoved, on('new', 10), around)).toEqual({ version: 'old', line: 52 });
  expect(placeOn(onlyRemoved, on('new', 60), around)).toBeUndefined();
});

test.for([
  ['Line 13', [], [13]],
  ['Lines 13–15 and 32–33', [], [13, 14, 15, 32, 33]],
  ['Lines 1, 3 and 5', [2], [1, 3, 5]],
  ['Old line 4', [4], []],
  ['Old lines 4–5', [4, 5], []],
] as const)('names lines as “%s”', ([name, old, added]) => {
  expect(describeLines({ lines: linesFrom(old, added) })).toBe(name);
});

const column = [{ old: 10, new: 20 }, { old: 11 }, { old: 12 }, { new: 21 }, { old: 13, new: 22 }];

const about = (old: readonly number[], added: readonly number[], under: 'old' | 'new' = 'new') => ({
  lines: linesFrom(old, added),
  under,
});

test.for([
  ['from the first covered line to the last', about([11], [21]), [1, 3], [1, 3]],
  ['from the top when it starts on an earlier page', about([], [15, 20]), [0, 0], [0]],
  ['to the end when it goes on to a later page', about([], [22, 40]), [4, 4], [4]],
  ['all of a page between its lines', about([], [15, 40]), [0, 4], []],
] as const)('joins %s', ([, covered, [from, to], solid]) => {
  expect(stretchOn(column, covered)).toMatchObject({ from, to, solid: new Set(solid) });
});

test('joins nothing on a page without its lines', () => {
  expect(stretchOn(column, about([], [40]))).toBeUndefined();
  expect(stretchOn(column, about([], [3]))).toBeUndefined();
});

test('a comment on the code of a deleted file is about its old lines', () => {
  const covered = { lines: linesFrom([], [28]), under: 'new', characters: [2, 5] } as const;

  expect(aboutDeleted(covered)).toEqual({ ...covered, lines: linesFrom([28], []), under: 'old' });
});
