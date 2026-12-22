import { expect, test } from 'vitest';

import { markChanges } from './pictureChange.ts';

test('marks changed pixels and ignores differences too small to see', () => {
  const before = Uint8ClampedArray.from([10, 10, 10, 255, 200, 0, 0, 255, 0, 0, 0, 0]);
  const after = Uint8ClampedArray.from([12, 10, 10, 255, 0, 200, 0, 255, 0, 0, 0, 255]);
  const mask = new Uint8ClampedArray(before.length);

  expect(markChanges(before, after, mask)).toBe(2);
  expect(Array.from(mask)).toEqual([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255]);
});

test('ignores a new color where the picture is almost clear', () => {
  const before = Uint8ClampedArray.from([0, 0, 0, 1]);
  const after = Uint8ClampedArray.from([255, 255, 255, 1]);

  expect(markChanges(before, after, new Uint8ClampedArray(before.length))).toBe(0);
});
