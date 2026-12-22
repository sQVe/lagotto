import { expect, test } from 'vitest';

import { matchFiles } from './narrow.ts';

const files = [
  { path: 'src/ui/Panel.ts', group: 'Code' },
  { path: 'src/core/queue.ts', from: 'src/core/worker.ts', group: 'Code' },
  { path: 'src/ui/Panel.test.ts', group: 'Tests' },
  { path: 'docs/panel.md', group: 'Docs' },
];

test.for([
  ['', [], null],
  ['  ', [], null],
  ['panel', [], [0, 2, 3]],
  ['PANEL ui', [], [0, 2]],
  ['worker', [], [1]],
  ['core panel', [], []],
  ['', ['Tests'], [2]],
  ['', ['Tests', 'Docs'], [2, 3]],
  ['src', ['Tests'], [2]],
  ['missing', [], []],
] as const)('"%s" in %j finds %j', ([name, kinds, expected]) => {
  expect(matchFiles(files, { name, kinds })).toEqual(expected);
});

test('matches a renamed file by either path, but not by words split across both', () => {
  expect(matchFiles(files, { name: 'queue worker', kinds: [] })).toEqual([]);
});
