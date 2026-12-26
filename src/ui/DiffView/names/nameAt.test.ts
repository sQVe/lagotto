import { expect, test } from 'vitest';

import { nameIn } from './nameAt.ts';

test('finds the name that holds a character, and no other sign', () => {
  const text = 'const $a = run_2(b);';

  expect(nameIn(text, 7, 8)).toEqual([6, 8]);
  expect(nameIn(text, 11, 12)).toEqual([11, 16]);
  expect(nameIn(text, 16, 17)).toBeUndefined();
  expect(nameIn(text, 40, 41)).toBeUndefined();
  expect(nameIn('x = 2px', 5, 6)).toEqual([5, 7]);
});

test('finds the first name of what is selected, and the one on either side of a click', () => {
  expect(nameIn('run(b, c)', 3, 9)).toEqual([4, 5]);
  // A click behind `run`, and one before it.
  expect(nameIn('a run(b)', 4, 6)).toEqual([2, 5]);
  expect(nameIn('a run(b)', 1, 3)).toEqual([2, 5]);
});
