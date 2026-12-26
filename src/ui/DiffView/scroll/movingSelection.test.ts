import { expect, test } from 'vitest';

import { moving } from './moving.ts';
import type { Moving } from './moving.ts';

/** Two files, with code selected in the first one. */
const startWithSelection = () => {
  const review = { selected: ['const total = 1;'], spot: { chosen: undefined } };

  const parts = {
    node: { scrollTop: 0, clientHeight: 400 },
    laid: {
      plan: {
        starts: new Map([
          [0, 0],
          [1, 800],
        ]),
      },
    },
    spot: review.spot,
    scroller: { seek: () => undefined },
    reading: { topFor: () => 800 },
    screen: { draw: () => undefined, forget: () => undefined },
    cancelSwap: () => undefined,
    settling: { settle: () => undefined },
    clearSelection: () => {
      review.selected = [];
    },
  };

  // SAFETY: Going to a place in a file uses only these parts.
  const move = moving(parts as unknown as Parameters<typeof moving>[0]);

  return { move, review };
};

test.for<[string, (move: Moving) => void]>([
  [
    'a file',
    (move) => {
      move.visit(1);
    },
  ],
  [
    'a change',
    (move) => {
      move.enter(1, 'first');
    },
  ],
  [
    'a match',
    (move) => {
      move.toMatch(1);
    },
  ],
])('nothing stays selected elsewhere after going to %s', ([, go]) => {
  const { move, review } = startWithSelection();

  go(move);

  expect(review.spot.chosen).toMatchObject({ index: 1 });
  expect(review.selected).toEqual([]);
});
