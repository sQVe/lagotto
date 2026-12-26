import { expect, test } from 'vitest';

import { hiddenFiles } from '../core/hiddenFiles.ts';
import { countHidden, describeHidden } from './hiding.ts';

const files = [
  { path: 'src/view.ts' },
  { path: 'src/view.ts.snap' },
  { path: 'docs/guide.md' },
  { path: 'pnpm-lock.yaml' },
];

const find = (
  {
    shared = [],
    everywhere = '',
    here = '',
  }: {
    shared?: readonly string[];
    everywhere?: string;
    here?: string;
  },
  passed: Parameters<typeof hiddenFiles>[0]['passed'] = [],
) =>
  Array.from(
    hiddenFiles({
      review: { files, lagottoFile: { hide: shared } },
      choices: { hide: here, hideEverywhere: everywhere },
      passed,
    }),
  );

test('adds up what the three places hide, and tells them apart', () => {
  const places = { shared: ['*.snap'], everywhere: 'pnpm-lock.yaml', here: 'docs/' };

  expect(find(places)).toEqual([
    [1, 'lagottoFile'],
    [2, 'here'],
    [3, 'everywhere'],
  ]);

  expect(find(places, ['lagottoFile'])).toEqual([
    [2, 'here'],
    [3, 'everywhere'],
  ]);

  expect(find(places, ['lagottoFile', 'everywhere'])).toEqual([[2, 'here']]);
});

test('lets the reader bring back what lagotto.json hides, and not the other way around', () => {
  expect(find({ shared: ['*.snap'], here: '!view.ts.snap' })).toEqual([]);
  expect(find({ shared: ['*.snap'], everywhere: '!view.ts.snap' })).toEqual([]);
  expect(find({ shared: ['docs/'], here: '!docs/guide.md' })).toEqual([]);
  expect(find({ shared: ['*.md'], here: '!docs/' })).toEqual([]);
  expect(find({ shared: ['docs/'], everywhere: '!docs/', here: 'docs/' })).toEqual([[2, 'here']]);
  expect(find({ shared: ['!*.snap'], here: '*.snap' })).toEqual([[1, 'here']]);
});

test.for([
  [[2], '1 of 4 files hidden'],
  [[1, 2], '2 of 4 files hidden, 1 by lagotto.json'],
  [[1, 2, 3], '3 of 4 files hidden, 1 by lagotto.json, 1 in all repositories'],
] as const)('says for %j that %s', ([hidden, words]) => {
  const places = new Map([
    [1, 'lagottoFile'],
    [2, 'here'],
    [3, 'everywhere'],
  ] as const);

  expect(describeHidden(hidden.length, 4, countHidden(places, hidden))).toBe(words);
});
