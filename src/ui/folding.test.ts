import { expect, test } from 'vitest';

import { describeFiles } from './folding.ts';

test.for([
  ['all are open', [0, 1], [], { open: true, closed: false }],
  ['one is closed', [0, 1], [1], { open: true, closed: true }],
  ['all are closed', [0, 1], [1, 0], { open: false, closed: true }],
  ['only a file that is not listed is closed', [0, 1], [2], { open: true, closed: false }],
  ['only a file that is not listed is open', [0], [0], { open: false, closed: true }],
  ['none is listed', [], [0], { open: false, closed: false }],
] as const)('when %s', ([, listed, closed, folds]) => {
  expect(describeFiles({ listed, closed })).toEqual(folds);
});
