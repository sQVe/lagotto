import { expect, test } from 'vitest';

import type { Lines } from '../../../core/lineRanges.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { stopList } from '../layout/stopList.ts';
import type { Chosen } from './currentStop.ts';
import { keepNumbers } from './keepNumbers.ts';

/** A change of 23 lines, and one line further down. */
const file: FileEntry = {
  path: 'a.ts',
  label: 'Modified',
  kind: 'change',
  additions: 24,
  deletions: 0,
  first: 0,
  pages: [60],
  stops: [
    [0, 1],
    [50, 51],
  ],
  edits: [
    [0, 0, 0, 1, 23],
    [50, 27, 0, 51, 1],
  ],
};

const middle: Lines = { old: [], new: [[8, 12]] };

/** Says where the reader is after the marks change, and which change was just marked. */
const lineAfter = (before: Lines, after: Lines, change: number, marked?: number) => {
  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap<object, number>(),
    estimates: new Map<number, number>(),
  };

  const { blocks, starts } = layout([file], new Set(), new Map(), documents, [0]);
  let parts = new Map([[0, before]]);

  const stops = stopList({
    blocks: () => blocks,
    startOf: (index) => starts.get(index) ?? 0,
    layout: () => 'split',
    parts: () => parts,
    rowsOn: () => undefined,
  });

  const chosen: Chosen = {
    index: 0,
    change,
    ...(marked === undefined ? {} : { marked: { change: marked } }),
    depth: 10,
    settling: false,
    scroll: 0,
    viewport: 0,
  };

  const renumber = keepNumbers({
    spot: { chosen },
    stops,
    depthOnScreen: ({ row }) => row,
  });

  parts = new Map([[0, after]]);
  renumber();

  return {
    line: stops.all()[Number(chosen.change)]?.line,
    marked: chosen.marked?.change,
    depth: chosen.depth,
  };
};

const none: Lines = { old: [], new: [] };

test('the reader stays at a change when one above it parts or joins', () => {
  expect(lineAfter(none, middle, 1).line).toBe(51);
  expect(lineAfter(middle, none, 3).line).toBe(51);
});

test('the reader is at the whole change when the part they were at joins it', () => {
  expect(lineAfter(middle, none, 1).line).toBe(1);
});

test('what was just marked keeps its place too', () => {
  expect(lineAfter(middle, none, 3, 2)).toMatchObject({ line: 51, marked: 0 });
});

test('the code stays still when the change that the reader is at starts further up', () => {
  // The part starts seven rows into the change.
  expect(lineAfter(middle, none, 1).depth).toBe(3);
});
