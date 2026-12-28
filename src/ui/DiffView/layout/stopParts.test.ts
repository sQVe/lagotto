import { expect, test } from 'vitest';

import { everyLine, noLines } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import { stopParts } from './stopParts.ts';

const entry = {
  path: 'a.ts',
  label: 'Modified',
  kind: 'change',
  additions: 1,
  deletions: 0,
} as const;

const viewedIn = (lines: Partial<Lines>): Lines => ({ ...noLines, ...lines });

/** A new file of 23 lines. */
const added = {
  ...entry,
  first: 0,
  pages: [23],
  stops: [[0, 1]],
  edits: [[0, 0, 0, 1, 23]],
} as const;

test('viewed lines in the middle of a change make three of it', () => {
  const parts = stopParts(added, 'split', viewedIn({ new: [[8, 12]] }));

  expect(parts).toEqual([
    [0, 1],
    [7, 8],
    [12, 13],
  ]);
});

test('a change is one again when all or none of it is viewed', () => {
  expect(stopParts(added, 'split', noLines)).toEqual([[0, 1]]);
  expect(stopParts(added, 'split', viewedIn({ new: [[1, 23]] }))).toEqual([[0, 1]]);
  expect(stopParts(added, 'split', everyLine)).toEqual([[0, 1]]);
});

/** Three lines replaced by two, and a line added two unchanged lines below. */
const replaced = {
  ...entry,
  first: 0,
  pages: [9],
  stops: [[1, 2]],
  edits: [
    [1, 2, 3, 2, 2],
    [6, 7, 0, 6, 1],
  ],
  unified: {
    first: 1,
    pages: [11],
    stops: [[1, 2]],
    edits: [
      [1, 2, 3, 2, 2],
      [8, 7, 0, 6, 1],
    ],
    starts: { split: [[1, 1]], unified: [[1, 1]] },
  },
} as const;

test('a part starts at its first changed line, not at the unchanged ones above', () => {
  const lines = viewedIn({ old: [[2, 4]], new: [[2, 3]] });

  expect(stopParts(replaced, 'split', lines)).toEqual([
    [1, 2],
    [6, 6],
  ]);

  expect(stopParts(replaced, 'unified', lines)).toEqual([
    [1, 2],
    [8, 6],
  ]);
});

test('a row in two columns is viewed when both of its lines are', () => {
  const lines = viewedIn({ new: [[2, 3]] });

  expect(stopParts(replaced, 'split', lines)).toEqual([[1, 2]]);

  expect(stopParts(replaced, 'unified', lines)).toEqual([
    [1, 2],
    [4, 2],
    [8, 6],
  ]);
});

test('a part with only removed lines keeps its old line', () => {
  const lines = viewedIn({ old: [[2, 3]], new: [[2, 3]] });

  expect(stopParts(replaced, 'split', lines)).toEqual([
    [1, 2],
    [3, 4, 4],
  ]);
});

test('changes that were apart stay apart', () => {
  const file = {
    ...entry,
    first: 0,
    pages: [60],
    stops: [
      [0, 1],
      [50, 51],
    ],
    edits: [
      [0, 0, 0, 1, 2],
      [50, 49, 0, 51, 2],
    ],
  } as const;

  const all = viewedIn({ new: [[1, 60]] });

  expect(stopParts(file, 'split', all)).toEqual(file.stops);

  expect(stopParts(file, 'split', viewedIn({ new: [[52, 52]] }))).toEqual([
    [0, 1],
    [50, 51],
    [51, 52],
  ]);
});

test('in two columns, the lines beside each other are the ones that are drawn there', () => {
  const file = {
    ...entry,
    first: 4,
    pages: [2, 3],
    stops: [[2, 3]],
    edits: [[2, 3, 2, 3, 3]],
  } as const;

  const inserted = viewedIn({ new: [[4, 4]] });

  /** The second page. The inserted line has nothing beside it. */
  const rows = [
    { row: 0, old: 3, new: undefined },
    { row: 0, old: undefined, new: 3 },
    { row: 1, old: undefined, new: 4 },
    { row: 2, old: 4, new: undefined },
    { row: 2, old: undefined, new: 5 },
  ];

  const parts = stopParts(file, 'split', inserted, (_, page) => (page === 5 ? rows : undefined));

  expect(parts).toEqual([
    [2, 3],
    [3, 4],
    [4, 5],
  ]);
});
