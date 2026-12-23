import { expect, test } from 'vitest';

import { carryOver } from './carryOver.ts';

const no = undefined;

const split = (text: string) => text.split(' ').filter(Boolean);

test.for([
  ['the same lines', 'a b c', 'a b c', [0, 1, 2]],
  ['the same repeated lines', 'a a a', 'a a a', [0, 1, 2]],
  ['an edited line', 'a b c', 'a x c', [0, no, 2]],
  ['a new line', 'a b c', 'a x b c', [0, no, 1, 2]],
  ['a line that is gone', 'a b c', 'a c', [0, 2]],
  ['a line that moved', 'a b c d', 'b c d a', [1, 2, 3, no]],
  ['one of three equal lines that is gone', 'x x x', 'x x', [no, no]],
  ['one of three equal changes that is gone', 'x y x y x y', 'x y x y', [no, no, no, no]],
  ['equal lines beside an edit', 'a x x b c', 'a x x b d', [0, 1, 2, 3, no]],
  ['one more equal line', 'a x x b', 'a x x x b', [0, no, no, no, 3]],
  ['an equal line in place of another', 'a x b', 'a b b', [0, no, no]],
  ['nothing before', '', 'a', [no]],
  ['nothing after', 'a', '', []],
] as const)('finds %s', ([, before, after, found]) => {
  expect(carryOver(split(before), split(after))).toEqual(found);
});
