import { expect, it } from 'vitest';

import type { Numbered } from './lines.ts';
import { tiesOn } from './ties.ts';

const column: readonly Numbered[] = [1, 2, 3, 4, 5].map((line) => ({ new: line }));

const about = (id: string, ...ranges: readonly (readonly [number, number])[]) => ({
  id,
  lines: { old: [], new: ranges },
});

it('joins covered lines with a solid line and those between them with a dotted one', () => {
  expect(tiesOn(column, [about('a', [1, 2], [4, 4])], undefined)).toEqual([
    { beside: 'solid', below: 'solid' },
    { beside: 'solid', below: 'dotted' },
    { beside: 'dotted', below: 'dotted' },
    { beside: 'solid', below: undefined },
    { beside: undefined, below: undefined },
  ]);
});

it('goes on below the last line of a page when the comment ends on a later one', () => {
  expect(tiesOn(column, [about('a', [5, 9])], undefined)[4]).toEqual({
    beside: 'solid',
    below: 'dotted',
  });
});

it('fades the other comments, but not where the lit one passes', () => {
  const ties = tiesOn(column, [about('a', [2, 2]), about('b', [1, 1], [3, 3])], 'b');

  expect(ties.map(({ beside }) => beside)).toEqual([
    'solid',
    'dotted',
    'solid',
    undefined,
    undefined,
  ]);

  expect(tiesOn(column, [about('a', [2, 2])], 'b')[1]?.beside).toBe('faint');
});

it('draws only the passing line below a comment that ends there', () => {
  const ties = tiesOn(column, [about('a', [2, 2]), about('b', [1, 1], [4, 4])], undefined);

  expect(ties[1]).toEqual({ beside: 'solid', below: 'dotted' });
});
