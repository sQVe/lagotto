import { expect, test } from 'vitest';

import { listFiles } from './filePicker.ts';

test('a file name with hidden characters shows a sign for each, and opens the right file', () => {
  const files = [
    { path: 'src/a\u200B/photo\u202Egnp.ts', status: 'M' },
    { path: 'src/a\u2060/photo\u2066gnp.ts', status: 'M' },
  ];

  const from = { files, order: [0, 1], listed: [0, 1], selected: 0, recent: [], related: [] };
  const unchanged = ['src/lib\u00AD.gnp.ts'];

  const found = listFiles<string>({ ...from, unchanged }, 'gnp', {
    changed: (index) => 'file ' + index,
    unchanged: (path) => path,
  });

  const commands = found.flatMap((group) => group.commands);

  const shown = {
    name: 'photo\uFFFDgnp.ts',
    note: 'src/a\uFFFD',
    whole: 'src/a\uFFFD/photo\uFFFDgnp.ts',
  };

  expect(commands).toMatchObject([
    { ...shown, message: 'file 0' },
    { ...shown, message: 'file 1' },
    { name: 'lib\uFFFD.gnp.ts', note: 'src', message: 'src/lib\u00AD.gnp.ts' },
  ]);

  // The letters that were typed stay marked where they are.
  expect(commands[0]?.marks?.name.toSorted()).toEqual([6, 7, 8]);
  // The menu tells its rows apart by their labels.
  expect(new Set(commands.map(({ label }) => label)).size).toBe(commands.length);
});

test('typed lines go along with the file, and show beside its name', () => {
  const files = [{ path: 'src/cart.ts', status: 'M' }];
  const from = { files, order: [0], listed: [0], selected: 1, recent: [], related: [] };

  const found = listFiles<unknown>(
    { ...from, unchanged: ['src/cart.test.ts'] },
    '`src/cart.ts:17-23`',
    {
      changed: (index, at) => ({ index, ...at }),
      unchanged: (path, at) => ({ path, ...at }),
    },
  );

  expect(found.flatMap(({ commands }) => commands)).toMatchObject([
    { detail: 'Lines 17–23', message: { index: 0, lines: [17, 23] } },
    { detail: 'Lines 17–23', message: { path: 'src/cart.test.ts', lines: [17, 23] } },
  ]);
});

const files = ['menu.ts', 'card.ts', 'menu.test.ts', 'host.ts', 'app.ts'].map((path) => ({
  path,
  status: 'M',
}));

const order = [0, 1, 2, 3, 4];

const listed = (from: { recent: readonly number[]; related: readonly string[] }, query = '') =>
  listFiles<number | string>(
    { files, order, listed: order, selected: 0, unchanged: [], ...from },
    query,
    {
      changed: (index) => index,
      unchanged: (path) => path,
    },
  ).map(({ name, commands }) => [name, commands.map(({ message }) => message)]);

test('what belongs to the current file comes after the last two files, each file once', () => {
  const related = ['menu.test.ts', 'menu.css'];

  expect(listed({ recent: [3, 1, 4], related })).toEqual([
    ['Recent', [3, 1]],
    ['Belongs to menu.ts', [2, 'menu.css']],
    ['Earlier', [4]],
    ['All files', [0]],
  ]);

  expect(listed({ recent: [2, 1, 4], related })).toEqual([
    ['Recent', [2, 1]],
    ['Belongs to menu.ts', ['menu.css']],
    ['Earlier', [4]],
    ['All files', [0, 3]],
  ]);
});

test('the list stays as it is when nothing belongs to the file or something is typed', () => {
  const recent = [3, 1, 4];

  expect(listed({ recent, related: [] })).toEqual([
    ['Recent', recent],
    ['All files', [0, 2]],
  ]);

  expect(listed({ recent, related: ['menu.css'] }, 'menu.t')).toEqual(
    listed({ recent, related: [] }, 'menu.t'),
  );
});

test('both versions of a related file show that Git no longer tracks', () => {
  const twice = [
    { path: 'menu.ts', status: 'M' },
    { path: 'menu.test.ts', status: 'D' },
    { path: 'menu.test.ts', status: '?' },
  ];

  const from = { files: twice, order: [0, 1, 2], listed: [0, 1, 2], selected: 0, recent: [] };
  const pick = { changed: String, unchanged: String };
  const groups = listFiles<string>({ ...from, unchanged: [], related: ['menu.test.ts'] }, '', pick);

  expect(groups.map(({ commands }) => commands.map(({ message }) => message))).toEqual([
    [],
    ['1', '2'],
    [],
    ['0'],
  ]);
});

test('a related file that did not change says so', () => {
  const from = { files, order, listed: order, selected: 0, recent: [], unchanged: [] };
  const pick = { changed: String, unchanged: String };
  const groups = listFiles<string>({ ...from, related: ['menu.css', 'menu.test.ts'] }, '', pick);
  const own = groups.find(({ name }) => name === 'Belongs to menu.ts');

  expect(own?.commands.map(({ detail }) => detail)).toEqual(['Not changed', '']);
});
