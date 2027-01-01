import { expect, test } from 'vitest';

import { connectedRows } from './connectedRows.ts';

const height = 20;

const noteHeight = 50;

/** The lines of one column below each other without empty rows, each with its row. */
const column = (isOld: boolean, rows: readonly number[], shared: ReadonlySet<number>, noted = -1) =>
  rows.map((row, place) => ({
    nextElementSibling: {
      matches: (selector: string) => row === noted && selector === '[data-line-annotation]',
      getBoundingClientRect: () => ({ bottom: (place + 1) * height + noteHeight }),
    },
    dataset: { lineIndex: `${row},${row}`, lineType: shared.has(row) ? 'context' : 'change-' },
    closest: () => (isOld ? {} : null),
    getBoundingClientRect: () => ({ top: place * height, bottom: (place + 1) * height }),
  }));

/** Rows in both columns are unchanged, unless they are among the edited ones. */
const page = (
  old: readonly number[],
  next: readonly number[],
  edited: readonly number[] = [],
  noted?: number,
) => {
  const both = old.filter((row) => next.includes(row) && !edited.includes(row));
  const shared = new Set(both);
  const lines = [...column(true, old, shared), ...column(false, next, shared, noted)];

  return connectedRows({ querySelectorAll: () => lines } as unknown as ShadowRoot);
};

test('an unchanged row reaches from its highest line to its lowest one', () => {
  const { extentOf } = page([0, 4, 5], [0, 1, 2, 3, 4, 5]);

  expect(extentOf(0, [1])).toEqual({ top: 0, bottom: 20 });
  expect(extentOf(4, [1])).toEqual({ top: 20, bottom: 100 });
});

test('an added line is where it is drawn, and not where the old version lacks it', () => {
  // Row 1 to 3 are only new, so the old column goes on three lines higher.
  const { extentOf } = page([0, 4, 6], [0, 1, 2, 3, 4, 5, 6]);

  expect(extentOf(5, [1, 5])).toEqual({ top: 100, bottom: 120 });
});

test('a change reaches over the lines of both columns, up to its last row', () => {
  // Three old lines became one, below two that were only removed.
  const { extentOf } = page([0, 1, 2, 3, 4, 5, 6], [0, 3, 4, 6], [4]);

  expect(extentOf(4, [1, 4])).toEqual({ top: 40, bottom: 100 });
  expect(extentOf(5, [1, 4])).toEqual({ top: 100, bottom: 120 });
});

test('a change has all of its lines, though its last one is above its first one', () => {
  // Row 1 to 4 are only new. The change from row 6 adds one, and removes row 8 below an unchanged one.
  const { extentOf } = page([0, 5, 7, 8, 9], [0, 1, 2, 3, 4, 5, 6, 7, 9]);

  expect(extentOf(6, [1, 6])).toEqual({ top: 60, bottom: 140 });
  expect(extentOf(8, [1, 6])).toEqual({ top: 60, bottom: 140 });
});

test('a change ends below the comment on its last line, and above a comment on another line', () => {
  // Row 1 to 3 are only new.
  const onLast = page([0, 4], [0, 1, 2, 3, 4], [], 3);
  const onNext = page([0, 4], [0, 1, 2, 3, 4], [], 4);

  expect(onLast.noteEndOf(3, [1])).toBe(80 + noteHeight);
  expect(onNext.noteEndOf(3, [1])).toBe(80);
  expect(onNext.noteEndOf(4, [1])).toBe(100 + noteHeight);
});

test('a row has the line of the version that is asked for, or the only one', () => {
  const { lineIn, left, right } = page([0, 1, 2], [0, 1], [1]);

  expect(lineIn(1)).toBe(right[1]?.element);
  expect(lineIn(1, 'left')).toBe(left[1]?.element);
  expect(lineIn(2, 'right')).toBe(left[2]?.element);
});

test('a page without lines has no place for a row', () => {
  const { extentOf } = page([], []);

  expect(extentOf(0, [])).toBeUndefined();
});
