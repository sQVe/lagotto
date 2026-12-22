import { expect, test } from 'vitest';

import { firstPlace, placeIn } from './place.ts';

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
        [1, 1, 0],
        [97, 97, 0],
        [200, 200, 0],
      ],
      unified: [
        [1, 1, 0],
        [97, 1, 0],
        [101, 93, 1],
        [200, 200, 0],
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

// Two hundred lines replaced by one hundred, before three unchanged ones.
const rewrite = {
  first: 0,
  pages: [96, 96, 11],
  unified: {
    first: 3,
    pages: [96, 96, 96, 15],
    starts: {
      split: [
        [1, 1, 0],
        [97, 97, 0],
        [193, 101, 0],
      ],
      unified: [
        [1, 1, 0],
        [97, 1, 0],
        [193, 1, 0],
        [201, 89, 1],
      ],
    },
  },
} as const;

test.for([
  [4, 'left', 1],
  [5, 'left', 2],
  [6, 'right', 0],
] as const)('starts at the first line of page %i', ([page, side, split]) => {
  const place = firstPlace(rewrite, page, 'unified');

  expect(place).toEqual({ page, side, line: 0 });
  expect(placeIn(rewrite, place, 'split').page).toBe(split);
});

test('keeps the place in a file with the same pages in both layouts', () => {
  const place = { page: 3, side: 'right', line: 5 } as const;

  expect(placeIn({ first: 3, pages: [9] }, place, 'unified')).toBe(place);
});
