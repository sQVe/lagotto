import { expect, test } from 'vitest';

import { lineJump } from './lineJump.ts';

/** Three short files, which are all on screen at once. */
const start = () => {
  const spot = {
    chosen: undefined as { index: number; change?: number } | undefined,
    checkChosen: () => undefined,
    returnTo: () => undefined,
  };

  const told: number[] = [];

  const parts = {
    node: { scrollTop: 0, clientHeight: 400 },
    laid: { plan: { starts: new Map([0, 1, 2].map((index) => [index, index * 100])) } },
    spot,
    list: { placeAtTop: () => ({ anchor: undefined, delta: 0, order: [0, 1, 2] }) },
    screen: { draw: () => undefined },
    clearSelection: () => undefined,
    cancelSwap: () => undefined,
    move: {
      pick: (index: number) => {
        told.push(index);
      },
    },
  };

  // SAFETY: Remembering a place and going back to it uses only these parts.
  const jump = lineJump(parts as unknown as Parameters<typeof lineJump>[0]);

  return { jump, spot, told };
};

test('going back finds the file that was current, also when another one is at the top', () => {
  const { jump, spot, told } = start();

  jump.remember();
  spot.chosen = { index: 1, change: 2 };
  jump.remember();
  spot.chosen = { index: 2 };

  jump.goBack();
  expect(spot.chosen).toMatchObject({ index: 1, change: 2, settling: false });
  expect(told).toEqual([1]);

  jump.goBack();
  expect(spot.chosen).toBeUndefined();
});
