import { Schema } from 'effect';
import { expect, test } from 'vitest';

import {
  addLines,
  countLines,
  everyLine,
  holdsLine,
  LineRanges,
  linesFrom,
  removeLines,
  sharedLines,
} from './lineRanges.ts';
import type { LineRange } from './lineRanges.ts';

const lines = (...ranges: LineRange[]) => ({ old: [], new: ranges });

test('joins lines that touch or overlap, in any order', () => {
  expect(addLines(lines([5, 6], [10, 12]), lines([1, 2], [3, 3], [11, 20]))).toEqual(
    lines([1, 3], [5, 6], [10, 20]),
  );
});

test.for([
  [
    [[1, 9]],
    [[3, 4]],
    [
      [1, 2],
      [5, 9],
    ],
  ],
  [
    [[1, 9]],
    [
      [1, 1],
      [9, 12],
    ],
    [[2, 8]],
  ],
  [
    [
      [1, 2],
      [5, 6],
    ],
    [[2, 5]],
    [
      [1, 1],
      [6, 6],
    ],
  ],
  [
    [
      [1, 2],
      [5, 6],
    ],
    [[1, 9]],
    [],
  ],
  [
    [[4, 5]],
    [
      [1, 2],
      [7, 8],
    ],
    [[4, 5]],
  ],
] as [LineRange[], LineRange[], LineRange[]][])('%j without %j is %j', ([from, removed, left]) => {
  expect(removeLines(lines(...from), lines(...removed))).toEqual(lines(...left));
});

test('takes lines away from every line and puts them back', () => {
  const some = linesFrom([3, 4, 8], [1]);

  expect(some).toEqual({
    old: [
      [3, 4],
      [8, 8],
    ],
    new: [[1, 1]],
  });

  expect(countLines(some)).toBe(4);
  expect(addLines(removeLines(everyLine, some), some)).toEqual(everyLine);
});

test('finds a line among the ranges', () => {
  const ranges: LineRange[] = [
    [2, 3],
    [7, 9],
  ];

  const found = [1, 2, 3, 4, 7, 9, 10].filter((line) => holdsLine(ranges, line));

  expect(found).toEqual([2, 3, 7, 9]);
});

test.for([
  [[], true],
  [
    [
      [0, 2],
      [4, 4],
    ],
    true,
  ],
  [
    [
      [4, 4],
      [0, 2],
    ],
    false,
  ],
  [
    [
      [0, 2],
      [2, 4],
    ],
    false,
  ],
  [[[2, 1]], false],
  [[[-1, 1]], false],
] as const)('takes %j for ranges: %s', ([ranges, valid]) => {
  const isRanges = Schema.is(LineRanges);

  expect(isRanges(ranges)).toBe(valid);
});

test('finds the lines that are in both', () => {
  const one = { old: [[1, 5]], new: [[3, 3]] } as const;
  const other = { old: [[4, 9]], new: [[4, 4]] } as const;

  expect(sharedLines(one, other)).toEqual({ old: [[4, 5]], new: [] });
});
