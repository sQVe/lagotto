import { afterEach, expect, test, vi } from 'vitest';

import { renderPictures, svgAddress } from './imagePreview.ts';
import { loadDocument, loadPictures, renderRow, rowsToOpen } from './prose.ts';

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

/** Ten times as many squares for each level, in a file that hardly grows. */
const squares = (levels: number) => {
  const groups = Array.from(
    { length: levels },
    (_, level) => `<g id="l${level + 1}">` + `<use href="#l${level}"/>`.repeat(10) + '</g>',
  );

  return `<svg><rect id="l0"/>${groups.join('')}</svg>\n`;
};

test('draws no image that repeats its parts too often', async () => {
  const small = squares(3);
  const large = squares(5);
  const { signal } = new AbortController();
  const added = { first: 0, pages: [1], kind: 'new', image: true };
  const changed = { ...added, kind: 'change' };

  const load = (after: string) =>
    loadDocument(
      0,
      added,
      async () => '',
      async () => '@@ -0,0 +1 @@\n+' + after,
      signal,
    );

  const grown = await loadDocument(
    0,
    changed,
    async () => small,
    async () => '@@ -1 +1 @@\n-' + small + '+' + large,
    signal,
  );

  const { visible } = await load(small);

  expect(large.length).toBeLessThan(1500);
  expect(visible.map((row) => row.pictures)).toEqual([{ after: svgAddress(small) }]);
  await expect(load(large)).rejects.toThrow('No picture to draw');

  expect(grown.visible.map((row) => row.pictures)).toEqual([
    { before: svgAddress(small), after: '' },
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

/** An element that keeps what it is given. */
class FakeElement {
  readonly children: unknown[] = [];
  readonly classList = { add: () => undefined };
  readonly dataset: Record<string, string> = {};
  readonly style = { paddingInlineStart: '', setProperty: () => undefined };
  tabIndex = 0;

  append(...children: readonly unknown[]): void {
    this.children.push(...children);
  }

  addEventListener(): void {}

  setAttribute(): void {}

  removeAttribute(name: string): void {
    if (name === 'tabindex') {
      this.tabIndex = 0;
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test('shows the full picture size in the tooltip once the image loads', () => {
  const image = Object.assign(new EventTarget(), { naturalWidth: 100, naturalHeight: 70 });
  const caption = new FakeElement();

  const createElement = (tag: string) => {
    if (tag === 'img') {
      return image;
    }

    return tag === 'figcaption' ? caption : new FakeElement();
  };

  vi.stubGlobal('document', { createElement });

  // SAFETY: the container only needs a style and append.
  const node = new FakeElement() as unknown as HTMLElement;

  renderPictures(node, { before: 'data:image/png;base64,AA==' }, new AbortController().signal);
  image.dispatchEvent(new Event('load'));

  expect(caption.dataset.tip).toBe('Before · 100 × 70');
});

/** Draws a new document, and gives the element with the text of each row. */
const draw = async (lines: readonly string[]) => {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });

  const { signal } = new AbortController();
  const patch = '@@ -0,0 +1,' + lines.length + ' @@\n+' + lines.join('\n+') + '\n';

  const { visible } = await loadDocument(
    0,
    { first: 0, pages: [1] },
    async () => '',
    async () => patch,
    signal,
  );

  return visible.flatMap((row) => {
    const node = new FakeElement();
    const shown = new AbortController();

    // SAFETY: a row of text only needs what FakeElement has.
    renderRow(node as unknown as HTMLElement, row, () => undefined, shown.signal);

    const [text] = node.children as FakeElement[];

    const elements = (text?.children ?? []) as FakeElement[];

    const remove = () => {
      shown.abort();
    };

    return elements.map((element) => ({ element, remove }));
  });
};

test('starts each paragraph of a list item as far in as the first one', async () => {
  const rows = await draw(['- One.', '', '  More.', '', '  1. Two.', '', '     More.']);

  expect(rows.map(({ element }) => element.style.paddingInlineStart)).toEqual([
    '32px',
    '32px',
    '48px',
    '48px',
  ]);
});

test('lets Tab stop at one line of each block of code, also after that line leaves', async () => {
  const rows = await draw([
    '~~~',
    'short',
    '\tthe longest',
    'long',
    '~~~',
    '',
    '~~~',
    'next',
    '~~~',
  ]);

  const stops = () => rows.map(({ element }) => element.tabIndex);

  expect(stops()).toEqual([0, -1, -1, 0]);

  rows[0]?.remove();

  const [, ...left] = stops();

  expect(left).toEqual([0, -1, 0]);
});
