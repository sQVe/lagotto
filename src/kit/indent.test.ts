import { expect, test } from 'vitest';

import { indentOf } from './indent.ts';

test.for([
  ['', 0],
  ['code', 0],
  ['    code', 4],
  ['\t\tcode', 4],
  // A tab goes on to the next stop, so a space before it takes no room of its own.
  [' \tcode', 2],
  ['\t * code', 3],
  ['  code\tmore', 2],
] as const)('counts the columns before the text in %j', ([text, columns]) => {
  expect(indentOf(text)).toBe(columns);
});
