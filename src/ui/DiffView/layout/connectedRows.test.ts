import { expect, test } from 'vitest';

import { connectedRows } from './connectedRows.ts';

const height = 20;

/** The lines of one column, each with its row, below each other without empty rows. */
const column = (isOld: boolean, rows: readonly number[]) =>
  rows.map((row, place) => ({
    dataset: { lineIndex: `${row},${row}` },
    closest: () => (isOld ? {} : null),
    getBoundingClientRect: () => ({ top: place * height, bottom: (place + 1) * height }),
  }));

const page = (old: readonly number[], next: readonly number[]) => {
  const lines = [...column(true, old), ...column(false, next)];

  return connectedRows({ querySelectorAll: () => lines } as unknown as ShadowRoot);
};

test('a row reaches from its highest line to its lowest one', () => {
  // Row 1 to 3 are only new, so the old line of row 4 is three lines higher.
  const { extentOf } = page([0, 4, 5], [0, 1, 2, 3, 4, 5]);

  expect(extentOf(0)).toEqual({ top: 0, bottom: 20 });
  expect(extentOf(4)).toEqual({ top: 20, bottom: 100 });
});

test('a row without an old line starts where that line would be', () => {
  const { extentOf } = page([0, 1, 2, 4], [0, 3, 4]);

  expect(extentOf(3)).toEqual({ top: 20, bottom: 60 });
});

test('a row below the last line of a column has its place at the end of that', () => {
  const { extentOf } = page([0], [0, 1, 2]);

  expect(extentOf(2)).toEqual({ top: 20, bottom: 60 });
});

test('no row starts above the one before it', () => {
  const { extentOf } = page([0, 1, 2, 3, 8, 9], [0, 4, 5, 6, 7, 8, 9]);
  const tops = Array.from({ length: 10 }, (_, row) => extentOf(row)?.top ?? -1);

  expect(tops).toEqual(tops.toSorted((a, b) => a - b));
});

test('a page with one column has the rows of that', () => {
  const one = page([], [0, 1]);
  const none = page([], []);

  expect(one.extentOf(1)).toEqual({ top: 20, bottom: 40 });
  expect(none.extentOf(0)).toBeUndefined();
});
