import { expect, test } from 'vitest';

import { pageWith, placeIn } from './place.ts';

// One hundred lines replaced by as many, then a line replaced further down.
const file = {
  first: 10,
  pages: [96, 4, 1],
  breaks: [2],
  unified: {
    first: 20,
    pages: [96, 96, 8, 2],
    breaks: [3],
    starts: {
      split: [
        [1, 1],
        [97, 97],
        [200, 200],
      ],
      unified: [
        [1, 1],
        [97, 1],
        [101, 93],
        [200, 200],
      ],
    },
  },
} as const;

test.for([
  ['an old line', { page: 11, side: 'left', line: 2 }, { page: 21, side: 'left', line: 2 }],
  ['a new line', { page: 11, side: 'right', line: 2 }, { page: 22, side: 'right', line: 6 }],
  [
    'a new line pages away',
    { page: 10, side: 'right', line: 9 },
    { page: 21, side: 'right', line: 9 },
  ],
  [
    'a line of a later hunk',
    { page: 12, side: 'left', line: 0 },
    { page: 23, side: 'left', line: 0 },
  ],
] as const)('finds %s in both layouts', ([, split, unified]) => {
  expect(placeIn(file, split, 'unified')).toEqual(unified);
  expect(placeIn(file, unified, 'split')).toEqual(split);
  expect(placeIn(file, unified, 'unified')).toEqual(unified);
});

test('keeps the place in lines that the reader opened', () => {
  const place = { page: 40, side: 'right', line: 5 } as const;

  expect(placeIn(file, place, 'unified')).toEqual(place);
  expect(placeIn(file, place, 'split')).toEqual(place);
});

test('keeps the place in a file with the same pages in both layouts', () => {
  const place = { page: 3, side: 'right', line: 5 } as const;

  expect(placeIn({ first: 3, pages: [9] }, place, 'unified')).toBe(place);
});

test('finds the page of a line by its number, also when that line is hidden', () => {
  expect(pageWith(file, { side: 'right', number: 95 }, 'split')).toBe(10);
  expect(pageWith(file, { side: 'right', number: 95 }, 'unified')).toBe(22);
  expect(pageWith(file, { side: 'left', number: 150 }, 'split')).toBe(11);
  expect(pageWith({ first: 3, pages: [9] }, { side: 'left', number: 5 }, 'split')).toBeUndefined();
});
