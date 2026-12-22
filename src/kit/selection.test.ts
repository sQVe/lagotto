import { expect, test } from 'vitest';

import { proseCopy, selectedText, visibleReader } from './selection.ts';

test('copies partial lines across recycled pages in either direction', async () => {
  const pages = ['@@ -1,2 +1,2 @@\n-a\n+hi🦊\n tab\there\n', '@@ -3 +3 @@\n-old\n+end!\n'];
  const start = { page: 0, line: 0, offset: 2 };
  const end = { page: 1, line: 0, offset: 3 };
  const read = async (index: number) => pages[index] ?? '';
  expect(await selectedText(start, end, 'right', read)).toBe('🦊\ntab\there\nend');
  expect(await selectedText(end, start, 'right', read)).toBe('🦊\ntab\there\nend');
  expect(await selectedText({ ...start, offset: 0 }, end, 'left', read)).toBe('a\ntab\there\nold');
});

test('copy skips collapsed pages without reading their content', async () => {
  const requested: number[] = [];

  const read = async (page: number) => {
    requested.push(page);

    return '@@ -0,0 +1 @@\n+' + page + '\n';
  };

  const visible = visibleReader(read, new Set([1]));

  expect(
    await selectedText(
      { page: 0, line: 0, offset: 0 },
      { page: 2, line: 0, offset: 1 },
      'right',
      visible,
    ),
  ).toBe('0\n2');

  expect(requested).toEqual([0, 2]);
});

test('starts at the hunk header, not after a Unicode line separator in a header', async () => {
  const name = 'x\u2028@@ y';
  const page = `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n-a\n+b\n`;
  const read = async () => page;
  const point = { page: 0, line: 0, offset: 0 };

  expect(await selectedText(point, { ...point, offset: 1 }, 'right', read)).toBe('b');
});

test('ignores a caret and copies a reverse prose selection without controls', () => {
  const rows = ['one', 'two'];
  const start = { rows, line: 0, offset: 1 };
  expect(proseCopy(start, { ...start })).toBeUndefined();
  expect(proseCopy({ rows, line: 1, offset: 2 }, start)).toBe('ne\ntw');
});

test('forwards the viewport lifetime to copy reads', async () => {
  const { signal } = new AbortController();

  const read = visibleReader(
    async (_, lifetime) => (lifetime === signal ? 'owned' : 'lost'),
    new Set(),
  );

  expect(await read(0, signal)).toBe('owned');
});
