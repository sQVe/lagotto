import { expect, test } from 'vitest';

import { matchFiles } from './narrow.ts';

const files = [
  { path: 'src/ui/Panel.ts', group: 'Code' },
  { path: 'src/core/queue.ts', from: 'src/core/worker.ts', group: 'Code' },
  { path: 'src/ui/Panel.test.ts', group: 'Tests' },
  { path: 'docs/panel.md', group: 'Docs' },
];

const order = [0, 1, 2, 3];

test.for([
  ['', [], [0, 1, 2, 3]],
  ['  ', [], [0, 1, 2, 3]],
  ['panel', [], [0, 2, 3]],
  ['PANEL ui', [], [0, 2]],
  ['worker', [], [1]],
  ['core panel', [], []],
  ['', ['Tests'], [2]],
  ['', ['Tests', 'Docs'], [2, 3]],
  ['src', ['Tests'], [2]],
  ['missing', [], []],
] as const)('"%s" in %j finds %j', ([name, kinds, expected]) => {
  expect(matchFiles(files, order, { name, kinds })).toEqual(expected);
});

test('matches a renamed file by either path, but not by words split across both', () => {
  expect(matchFiles(files, order, { name: 'queue worker', kinds: [] })).toEqual([]);
});

test('lists the matches in the order asked for', () => {
  expect(matchFiles(files, [3, 2, 1, 0], { name: 'panel', kinds: [] })).toEqual([3, 2, 0]);
});

test('shows a pinned file past the kinds, but not past the name', () => {
  const tests = { kinds: ['Tests'], pinned: 3 };

  expect(matchFiles(files, order, { name: '', ...tests })).toEqual([2, 3]);
  expect(matchFiles(files, order, { name: 'src', ...tests })).toEqual([2]);
});

test.for([
  [{ only: 'src/' }, [0, 1, 2]],
  [{ only: ' , ' }, [0, 1, 2, 3]],
  [{ only: '# later' }, [0, 1, 2, 3]],
  [{ hide: '*.test.ts, docs/' }, [0, 1]],
  [{ only: 'src/', hide: 'src/core/' }, [0, 2]],
  [{ without: [0, 3] }, [1, 2]],
  [{ kinds: ['Code'], only: 'src/ui/', without: [2] }, [0]],
  [{ hide: '*', pinned: 3 }, [3]],
  [{ hide: '*', pinned: 3, name: 'src' }, []],
  [{ hide: 'src/core/worker.ts' }, [0, 1, 2, 3]],
] as const)('%j leaves %j', ([filter, expected]) => {
  expect(matchFiles(files, order, { name: '', kinds: [], ...filter })).toEqual(expected);
});
