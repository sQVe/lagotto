import { expect, test } from 'vitest';

import { listFiles } from './filePicker.ts';

test('a file name with hidden characters shows a sign for each, and opens the right file', () => {
  const files = [
    { path: 'src/a\u200B/photo\u202Egnp.ts', status: 'M' },
    { path: 'src/a\u2060/photo\u2066gnp.ts', status: 'M' },
  ];

  const from = { files, order: [0, 1], listed: [0, 1], selected: 0, recent: [] };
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
  const from = { files, order: [0], listed: [0], selected: 1, recent: [] };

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
