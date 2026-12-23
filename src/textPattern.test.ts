import { expect, test } from 'vitest';

import { isSearchable, textPattern } from './textPattern.ts';

test.each([
  ['retry', 'Retry', true],
  ['Retry', 'retry', false],
  ['Retry', 'Retry', true],
  ['a  b', 'a b', false],
  ['a.b', 'axb', false],
  ['f(x[0])', 'y = f(x[0]);', true],
  [String.raw`\d+ $1 ^{}|?*`, String.raw`is \d+ $1 ^{}|?* here`, true],
  ['a/b-c', 'a/b-c', true],
  ['å', 'Å', true],
])('searching for %j in %j', (query, text, matches) => {
  const pattern = textPattern(query);

  expect(pattern.test(text)).toBe(matches);
});

test.each([
  ['', false],
  ['a', false],
  ['   ', false],
  ['ab', true],
  [' a', true],
  ['🚀', false],
])('%j is enough to search for: %s', (query, enough) => {
  expect(isSearchable(query)).toBe(enough);
});
