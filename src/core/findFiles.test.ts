import { expect, it } from 'vitest';

import { findFiles } from './findFiles.ts';

const find = (paths: readonly string[], query: string) => {
  const files = paths.map((path) => ({ path }));

  return findFiles(files, Array.from(files.keys()), query).map(({ index }) => paths[index]);
};

const marked = (path: string, query: string) => {
  const [found] = findFiles([{ path }], [0], query);
  const marks = new Set(found?.marks);

  return path.replaceAll(/./gu, (letter, index: number) => (marks.has(index) ? letter : '-'));
};

it.each([
  ['stts', 'src/core/status.ts'],
  ['uisum', 'src/ui/summary.ts'],
  ['SUMMARY', 'src/ui/summary.ts'],
  ['summary ui', 'src/ui/summary.ts'],
  ['rv', 'src/ui/ReviewView.ts'],
  ['cm', 'src/ui/CommandMenu.ts'],
])('puts the file that %s stands for first', (query, path) => {
  const paths = [
    'docs/custom/results/overview.md',
    'src/core/status.ts',
    'src/ui/CommandMenu.ts',
    'src/ui/ReviewView.ts',
    'src/ui/summary.ts',
    'tests/custom/assets.test.ts',
  ];

  expect(find(paths, query)[0]).toBe(path);
});

it.each([
  ['the file name', 'menu', ['menu/a.ts', 'a/menu.ts'], 'a/menu.ts'],
  ['the start of a word', 'b', ['a/xb.ts', 'a/x-b.ts'], 'a/x-b.ts'],
  ['a capital after ß', 'b', ['maßband.ts', 'maßBand.ts'], 'maßBand.ts'],
  ['letters side by side', 'abc', ['a/xaxbxc.ts', 'a/xxxabc.ts'], 'a/xxxabc.ts'],
  ['a whole name', 'Button.ts', ['a/Button.tsx', 'long/Button.ts'], 'long/Button.ts'],
  ['the shorter path', 'a', ['long/a.ts', 'b/a.ts'], 'b/a.ts'],
])('prefers %s', (_, query, paths, first) => {
  expect(find(paths, query)).toEqual([first, ...paths.filter((path) => path !== first)]);
});

it('leaves out a file without every letter in order', () => {
  expect(find(['src/status.ts'], 'sttz')).toEqual([]);
  expect(find(['ab.ts'], 'ba')).toEqual([]);
  expect(find(['ab.ts'], 'a b z')).toEqual([]);
});

it('keeps the given order between equal matches', () => {
  const files = [{ path: 'a/x.ts' }, { path: 'b/x.ts' }];

  expect(findFiles(files, [1, 0], 'x')).toMatchObject([{ index: 1 }, { index: 0 }]);
});

it('keeps the given order when the same gaps come at different letters', () => {
  const paths = ['abcdxxe.ts', 'axxbcde.ts'];

  expect(find(paths, 'abcde')).toEqual(paths);
  expect(find(paths.toReversed(), 'abcde')).toEqual(paths.toReversed());
});

it('finds a letter in each of its forms', () => {
  expect(find(['docs/ος.ts'], 'ΟΣ')).toEqual(['docs/ος.ts']);
  expect(find(['docs/ΛΟΓΟΣ'], 'λογος')).toEqual(['docs/ΛΟΓΟΣ']);
  expect(find(['Straße.ts'], 'STRAẞE')).toEqual(['Straße.ts']);
  expect(find(['STRAẞE.ts'], 'straße')).toEqual(['STRAẞE.ts']);
});

it('marks the letters that matched best', () => {
  expect(marked('src/core/status.ts', 'stts')).toBe('---------st-----ts');
  expect(marked('src/ui/summary.ts', 'uisum')).toBe('----ui-sum-------');
  expect(marked('src/ui/summary.ts', 'sum ui')).toBe('----ui-sum-------');
  expect(marked('İx/İmage.ts', 'mage')).toBe('----mage---');
});

it('finds a renamed file by its old path, with nothing to mark', () => {
  const files = [{ path: 'src/button.ts', from: 'src/press.ts' }];

  expect(findFiles(files, [0], 'press')).toMatchObject([{ index: 0, marks: [] }]);
});

it('ranks a renamed file by the better of its two paths', () => {
  const files = [{ path: 'src/pressing.ts' }, { path: 'src/pre-s-s.ts', from: 'src/press.ts' }];

  expect(findFiles(files, [0, 1], 'press.ts')).toMatchObject([
    { index: 1, marks: [] },
    { index: 0 },
  ]);
});

it('matches whole characters, also those that take two places in a string', () => {
  expect(find(['😀🈁.ts'], '😁')).toEqual([]);
  expect(findFiles([{ path: '😀/a.ts' }], [0], '😀a')).toMatchObject([{ marks: [2, 0] }]);
});
