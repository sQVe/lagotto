import { expect, test } from 'vitest';

import { nothingKept } from './kept.ts';
import { moveKeptAndLost } from './moveKeptAndLost.ts';

const place = { index: 0, isInside: true, past: 0, page: 0, lines: [], rows: [], below: [] };
const same = (index: number) => index;
const files = [{}, {}, {}];
const seen = { ...nothingKept, place, reached: 2 };
const moves = { now: same, near: same, nearIn: (_: readonly number[], index: number) => index };

test('a newer version keeps the file that was reached by scrolling', () => {
  expect(moveKeptAndLost(seen, files, files, moves).picked).toBe(2);
});

test('a file only reached by scrolling does not keep the reader from a place left out', () => {
  const lost = { place: { ...place, index: 1 }, picked: undefined, order: [0, 1, 2] };
  const moved = moveKeptAndLost({ ...seen, lost }, files, files, moves);

  expect(moved.picked).toBeUndefined();
  expect(moved.lost?.picked).toBe(1);
});
