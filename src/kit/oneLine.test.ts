import { expect, test } from 'vitest';

import { oneLine } from './oneLine.ts';

test.for([
  ['order\ntotal.ts', 'order total.ts'],
  ['order\r\ntotal.ts', 'order total.ts'],
  ['order\rtotal.ts', 'order total.ts'],
  ['order  total.ts', 'order  total.ts'],
] as const)('%j takes one line and keeps its spaces', ([text, shown]) => {
  expect(oneLine(text)).toBe(shown);
});
