import { expect, test } from 'vitest';

import { gapStore } from '../gaps/gaps.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { blockWith, closestCode, numberOf, stretchesIn, withoutWhitespace } from './quietDiff.ts';

// Lines 11 to 20 move to the right inside a block that starts at new line 11 and ends at 22.
const file: FileEntry = {
  path: 'a.ts',
  label: 'Modified',
  kind: 'change',
  first: 0,
  pages: [18, 4],
  breaks: [1],
  stops: [[3, 11]],
  gaps: [
    [1, 1, 7],
    [24, 26, 16],
    [44, 46],
  ],
  additions: 14,
  deletions: 11,
  quiet: {
    first: 2,
    pages: [7, 4],
    breaks: [1],
    stops: [[3, 11]],
    gaps: [
      [1, 1, 7],
      [14, 15, 26],
      [44, 46],
    ],
    additions: 3,
    deletions: 1,
    starts: {
      quiet: [
        [8, 8],
        [40, 41],
      ],
      whole: [
        [8, 8],
        [40, 42],
      ],
    },
  },
};

const noDocuments = {
  rendered: new Set<number>(),
  loaded: new Map(),
  measured: new WeakMap(),
  estimates: new Map(),
};

const text = async () => '';
const old = async () => ({ lines: 0, headings: [] });

const drawn = (entry: FileEntry) => {
  const readers = { old, hidden: text };
  const gaps = gapStore([entry], text, readers, new AbortController().signal, () => undefined);
  const { blocks } = layout([entry], new Set(), new Map(), noDocuments, [0], 'split', gaps);

  return stretchesIn(blocks, 0, 'split', gaps);
};

test('draws the pages of the other diff, and nothing that only the whole one has', () => {
  const quiet = withoutWhitespace({
    ...file,
    unified: { ...file, starts: { split: [], unified: [] } },
  });

  expect(quiet).toMatchObject({ first: 2, additions: 3, deletions: 1, isQuiet: true });
  expect(quiet).not.toHaveProperty('unified');
  expect(withoutWhitespace(quiet)).toMatchObject({ first: 2, isQuiet: true });
});

test('finds a line in the other diff, or the hidden lines that it went into', () => {
  const whole = drawn(file);
  const quiet = drawn(withoutWhitespace(file));
  const near = numberOf(whole, { page: 0, side: 'right', line: 4 });
  const far = numberOf(whole, { page: 0, side: 'right', line: 12 });

  expect([near, far]).toEqual([12, 20]);
  expect(blockWith(quiet, 'right', 12)).toMatchObject({ block: { page: 2 }, line: 4 });
  expect(blockWith(quiet, 'right', 20)).toMatchObject({ block: { gap: 1 }, next: { page: 3 } });
  expect(blockWith(whole, 'left', 41)).toMatchObject({ block: { page: 1 }, line: 1 });
});

test('a line after the last page belongs to no block while the length is unknown', () => {
  expect(blockWith(drawn(file), 'right', 60)).toMatchObject({ block: undefined, next: undefined });
});

test('a line goes to the text of a file where only whitespace changed', () => {
  const starts = { quiet: [[1, 1]], whole: [[8, 8]] } as const;
  const note = { first: 2, pages: [1], additions: 0, deletions: 0, starts };
  const quiet = drawn(withoutWhitespace({ ...file, quiet: note }));

  expect(blockWith(quiet, 'right', 300)).toMatchObject({ block: { page: 2 }, line: 0 });
});

test('finds a line in a file that does not say where its pages start', () => {
  const { path, label, kind, first, breaks, gaps, pages } = file;
  const named = { path, label, kind, first, deletions: 0 };
  const created = drawn({ ...named, pages: [100, 100, 50], additions: 250 });
  const grown = drawn({ ...named, pages, breaks: breaks ?? [], gaps: gaps ?? [], additions: 3 });

  expect(blockWith(created, 'right', 1)).toMatchObject({ block: { page: 0 }, line: 0 });
  expect(blockWith(created, 'right', 174)).toMatchObject({ block: { page: 1 }, line: 73 });
  // Each hunk starts after what is hidden before it.
  expect(blockWith(grown, 'right', 43)).toMatchObject({ block: { page: 1 }, line: 1 });
});

test('finds the lines under many removed ones', () => {
  const { path, label, kind, first } = file;

  const moved = drawn({
    path,
    label,
    kind,
    first,
    pages: [96, 96, 66],
    additions: 100,
    deletions: 150,
    gaps: [
      [1, 1, 17],
      [176, 126],
    ],
    pageStarts: [
      [18, 18],
      [114, 21],
      [173, 60],
    ],
  });

  expect(closestCode(moved, 'right', 100)).toEqual({ page: 2, side: 'right', line: 40 });
  expect(closestCode(moved, 'left', 120)).toEqual({ page: 1, side: 'left', line: 6 });
  expect(numberOf(moved, { page: 2, side: 'right', line: 40 })).toBe(100);
});

test('goes to the code closest to a hidden line, also below the last code', () => {
  const stretches = drawn(file);

  expect(closestCode(stretches, 'right', 12)).toEqual({ page: 0, side: 'right', line: 4 });
  expect(closestCode(stretches, 'right', 30)).toEqual({ page: 1, side: 'right', line: 0 });
  expect(closestCode(stretches, 'right', 60)).toEqual({ page: 1, side: 'right', line: 3 });
});
