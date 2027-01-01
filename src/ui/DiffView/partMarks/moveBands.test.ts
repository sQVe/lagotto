import { expect, test } from 'vitest';

import { apart } from './moveBands.ts';

test('puts a label below another one that is in its place', () => {
  const labels = [{ top: 100 }, { top: 40 }, { top: 40 }, { top: 50 }];

  expect(apart(labels, 20)).toEqual([{ top: 40 }, { top: 60 }, { top: 80 }, { top: 100 }]);
});
