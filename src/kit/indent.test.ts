import { expect, test } from 'vitest';

import { indentOf } from './indent.ts';

test.for([
  ['', 2, 0],
  ['code', 2, 0],
  ['    code', 2, 4],
  ['\t\tcode', 2, 4],
  ['\t\tcode', 8, 16],
  // A tab goes on to the next stop, so a space before it takes no room of its own.
  [' \tcode', 2, 2],
  [' \tcode', 4, 4],
  ['\t * code', 2, 3],
  ['  code\tmore', 2, 2],
] as const)('counts the columns before the text in %j', ([text, tabWidth, columns]) => {
  expect(indentOf(text, tabWidth)).toBe(columns);
});
