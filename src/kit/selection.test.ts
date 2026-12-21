import { expect, test } from 'vitest';

import { selectedText } from './selection.ts';

test('copies partial lines across recycled pages in either direction', async () => {
  const pages = ['@@ -1,2 +1,2 @@\n-a\n+hi🦊\n tab\there\n', '@@ -3 +3 @@\n-old\n+end!\n'];
  const start = { page: 0, line: 0, offset: 2 };
  const end = { page: 1, line: 0, offset: 3 };
  const read = async (index: number) => pages[index] ?? '';
  expect(await selectedText(start, end, 'right', read)).toBe('🦊\ntab\there\nend');
  expect(await selectedText(end, start, 'right', read)).toBe('🦊\ntab\there\nend');
  expect(await selectedText({ ...start, offset: 0 }, end, 'left', read)).toBe('a\ntab\there\nold');
});
