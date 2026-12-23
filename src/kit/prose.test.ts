import { expect, test } from 'vitest';

import { svgAddress } from './imagePreview.ts';
import { loadDocument, loadPictures, rowsToOpen } from './prose.ts';

const fail = () => Promise.reject(new Error('Too large'));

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
    { first: 0, pages: [1], kind: 'new', image: true },
    async () => '',
    async () => '@@ -0,0 +1 @@\n+<svg/>\n',
    new AbortController().signal,
  );

  expect(view.visible.map((row) => row.pictures)).toEqual([{ after: svgAddress('<svg/>\n') }]);
});

test('keeps an emptied image apart from a deleted one', async () => {
  const view = await loadDocument(
    0,
    { first: 0, pages: [1], kind: 'change', image: true },
    async () => '<svg/>\n',
    async () => '@@ -1 +0,0 @@\n-<svg/>\n',
    new AbortController().signal,
  );

  expect(view.visible.map((row) => row.pictures)).toEqual([
    { before: svgAddress('<svg/>\n'), after: '' },
  ]);
});

test('shows the version it can read when the other one fails', async () => {
  const { signal } = new AbortController();
  const view = await loadPictures(0, fail, async () => 'data:new', signal);

  expect(view.visible.map((row) => row.pictures)).toEqual([{ before: '', after: 'data:new' }]);
  await expect(loadPictures(0, fail, async () => '', signal)).rejects.toThrow('No picture');
});

test('does not read patch pages when the host rejects the base document', async () => {
  let pageReads = 0;

  const read = async () => {
    pageReads++;

    return '@@ -1 +1 @@\n-old\n+new\n';
  };

  const pending = loadDocument(
    0,
    { first: 0, pages: [1, 1, 1] },
    fail,
    read,
    new AbortController().signal,
  );

  await expect(pending).rejects.toThrow('Too large');
  expect(pageReads).toBe(0);
});

test.for([
  ['above', { first: 0, last: 6 }],
  ['below', { first: 13, last: 19 }],
  ['all', { first: 0, last: 19 }],
] as const)('opens whole paragraphs from %s until that is enough lines', async ([from, rows]) => {
  const lines = Array.from({ length: 21 }, (_, index) => `Paragraph ${index}\n\n\n`);
  const text = lines.join('');

  const view = await loadDocument(
    0,
    { first: 0, pages: [1] },
    async () => text,
    async () => '@@ -61 +61 @@\n-Paragraph 20\n+Paragraph twenty\n',
    new AbortController().signal,
  );

  expect(rowsToOpen(view, { first: 0, last: 19, trailing: false }, from)).toEqual(rows);
});
