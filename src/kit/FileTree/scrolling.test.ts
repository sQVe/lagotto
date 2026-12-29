import type { FileTree as Tree } from '@pierre/trees';
import { expect, test, vi } from 'vitest';

import { scrolling } from './scrolling.ts';

const plain = {
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  shiftKey: false,
};

/** Presses a key on a row of a list with five. */
const press = (key: string, from: number, held: Partial<typeof plain> = {}) => {
  const tree: Pick<Tree, 'getVisibleCount' | 'getFocusedIndex' | 'getVisibleRows'> = {
    getVisibleCount: () => 5,
    getFocusedIndex: () => from,
    getVisibleRows: vi.fn<Tree['getVisibleRows']>(() => []),
  };

  const event = Object.assign(new Event('keydown', { cancelable: true }), plain, { key }, held);

  scrolling(tree, { clientHeight: 100 })(event);

  return {
    row: vi.mocked(tree.getVisibleRows).mock.lastCall?.[0],
    isTaken: event.defaultPrevented,
  };
};

test.for([
  ['j', 1, 2],
  ['k', 1, 0],
  ['J', 1, 2],
  ['k', 0, 0],
  ['j', 4, 4],
] as const)('%s on row %i goes to row %i, and never on to the code', ([key, from, row]) => {
  expect(press(key, from)).toEqual({ row, isTaken: true });
});

test('Shift+J is left for the review', () => {
  expect(press('J', 1, { shiftKey: true })).toEqual({ row: undefined, isTaken: false });
});
