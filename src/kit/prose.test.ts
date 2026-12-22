import { expect, test } from 'vitest';

import { svgAddress } from './imagePreview.ts';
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

test('keeps both versions of a changed image', async () => {
  const view = await loadDocument(
    0,
    { first: 0, pages: [1], image: true },
    async () => '<svg id="old"/>\n',
    async () => '@@ -1 +1 @@\n-<svg id="old"/>\n+<svg id="new"/>\n',
    new AbortController().signal,
  );

  expect(view.visible.map((row) => row.pictures)).toEqual([
    { before: svgAddress('<svg id="old"/>\n'), after: svgAddress('<svg id="new"/>\n') },
  ]);
});

test('shows only one version of an added image', async () => {
  const view = await loadDocument(
    0,
    { first: 0, pages: [1], image: true },
    async () => '',
    async () => '@@ -0,0 +1 @@\n+<svg/>\n',
    new AbortController().signal,
  );

  expect(view.visible.map((row) => row.pictures)).toEqual([{ after: svgAddress('<svg/>\n') }]);
});
