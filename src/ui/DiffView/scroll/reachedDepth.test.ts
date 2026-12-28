import { expect, test } from 'vitest';

import { reachedDepth } from './reachedDepth.ts';

test.for([
  { place: 'far from the end', top: 500, maximum: 2000, depth: 0 },
  { place: 'where the last screen starts', top: 1600, maximum: 2000, depth: 0 },
  { place: 'halfway through the last screen', top: 1800, maximum: 2000, depth: 200 },
  { place: 'at the end', top: 2000, maximum: 2000, depth: 400 },
  { place: 'past the end', top: 2001, maximum: 2000, depth: 400 },
  { place: 'at the start of a review that scrolls a little', top: 0, maximum: 100, depth: 0 },
  { place: 'at the end of a review that scrolls a little', top: 100, maximum: 100, depth: 400 },
  { place: 'in a review that does not scroll', top: 0, maximum: 0, depth: 0 },
])('has got $depth pixels down the screen $place', ({ top, maximum, depth }) => {
  expect(reachedDepth({ top, maximum, height: 400 })).toBe(depth);
});
