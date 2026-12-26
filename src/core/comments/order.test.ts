import { expect, test } from 'vitest';

import { addInOrder } from './order.ts';

const written: readonly string[] = ['a', 'b', 'c'];

test.for([
  ['before those that were written after it', 'b', ['a', 'c'], ['a', 'b', 'c']],
  ['last when nothing was written after it', 'c', ['a', 'b'], ['a', 'b', 'c']],
  ['last when its place is not known', 'new', ['a', 'b'], ['a', 'b', 'new']],
] as const)('a comment comes %s', ([, id, shown, expected]) => {
  const comments = shown.map((other): { readonly id: string } => ({ id: other }));

  const ids = addInOrder(comments, { id }, written).map((comment) => comment.id);

  expect(ids).toEqual(expected);
});
