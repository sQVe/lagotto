import { expect, test } from 'vitest';

import type { FoundLine } from '../core/review.ts';
import {
  describeMatches,
  firstMatchFrom,
  groupByFile,
  isTextSearch,
  matchAt,
  matchIn,
  openAtFirst,
  sameMatch,
} from './textSearch.ts';

const line = (file: number, count = 1): typeof FoundLine.Type => ({
  file,
  kind: 'added',
  line: 1,
  places: [
    [0, 0],
    [0, 0],
  ],
  count,
  excerpt: ['', 'text', ''],
});

const lines = [line(4), line(4, 2), line(1)];

test.each([
  [0, { row: 0, nth: 0 }],
  [1, { row: 1, nth: 0 }],
  [2, { row: 1, nth: 1 }],
  [3, { row: 2, nth: 0 }],
  [4, undefined],
])('match %i is at %j', (at, place) => {
  expect(matchAt(lines, at)).toEqual(place);
});

test('counts the matches before a line', () => {
  expect([0, 1, 2].map((row) => matchIn(lines, row))).toEqual([0, 1, 3]);
});

test.each([
  ['the file itself', 4, 0],
  ['a later file', 3, 3],
  ['the start again when none follows', 2, 0],
])('starts at %s', (_, file, at) => {
  expect(firstMatchFrom(lines, [4, 3, 1, 2], file)).toBe(at);
});

test('groups the lines by file in the order found', () => {
  const counts = groupByFile(lines).map(({ file, count }) => [file, count]);

  expect(counts).toEqual([
    [4, 3],
    [1, 1],
  ]);
});

test('opens files with few matches, unless they are closed in the diff', () => {
  expect(openAtFirst([line(0, 9), line(1, 10), line(2)], [2])).toEqual([0]);
});

test.each([
  [lines, false, 2, '3 of 4 matches in 2 of 52 files'],
  [[line(1)], false, 0, '1 of 1 match in 1 of 52 files'],
  [lines, true, 0, '1 of the first 4 matches in 2 of 52 files'],
  [[], false, 0, 'No matches'],
])('says where the reader is', (found, more, at, text) => {
  expect(describeMatches({ lines: found, more }, at, 52)).toBe(text);
});

test.each([
  ['name', 'retry', false],
  ['text', 'r', false],
  ['text', 're', true],
] as const)('a search for %s with %j is a text search: %s', (mode, query, expected) => {
  expect(isTextSearch({ mode, query })).toBe(expected);
});

test.each([
  ['moves with its line', 2, [line(0, 3), line(4), line(4, 2)], 5],
  ['is gone with its file', 3, [line(4), line(4, 2)], undefined],
])('a match %s', (_, at, others, found) => {
  const numbered = (all: typeof lines) => all.map((one) => ({ ...one, line: one.count }));

  expect(sameMatch(numbered(lines), at, numbered(others))).toBe(found);
});

test('a match that the limit leaves out gives way to the last one kept on its line', () => {
  expect(sameMatch([line(4, 3)], 2, [line(1, 5), line(4)])).toBe(5);
});
