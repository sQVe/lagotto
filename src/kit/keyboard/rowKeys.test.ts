import { expect, test } from 'vitest';

import { rowAfterKey } from './rowKeys.ts';

test.each([
  ['ArrowDown', 0, 1],
  ['ArrowDown', 2, 2],
  ['ArrowUp', 2, 1],
  ['ArrowUp', 0, -1],
  ['Home', 2, 0],
  ['End', 0, 2],
  ['a', 1, undefined],
])('%s in row %i of three goes to %s', (key, row, next) => {
  expect(rowAfterKey(key, row, 3)).toBe(next);
});
