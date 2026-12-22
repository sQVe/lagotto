import { expect, test } from 'vitest';

import { loadDocument } from './prose.ts';

test('falls back to source for a document made entirely of invisible metadata', async () => {
  const file = { first: 0, pages: [1] };

  const pending = loadDocument(
    0,
    file,
    async () => '',
    async () => '@@ -0,0 +1 @@\n+[link]: /guide\n',
    new AbortController().signal,
  );

  await expect(pending).rejects.toThrow('No visible Markdown');
});

test('falls back to source for a heading with no text', async () => {
  const pending = loadDocument(
    0,
    { first: 0, pages: [1] },
    async () => '',
    async () => '@@ -0,0 +1 @@\n+#\n',
    new AbortController().signal,
  );

  await expect(pending).rejects.toThrow('No visible Markdown');
});
