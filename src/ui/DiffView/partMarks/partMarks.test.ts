import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { countLines } from '../../../core/lineRanges.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { stopsIn } from '../layout/stops.ts';
import { pageCache } from '../pages/pageCache.ts';
import { loadDocument } from '../prose/prose.ts';
import { partMarks } from './partMarks.ts';

const guide: FileEntry = {
  path: 'guide.md',
  label: 'Modified',
  kind: 'change',
  additions: 1,
  deletions: 0,
  first: 0,
  pages: [9],
  markdown: true,
  stops: [[0, 1]],
};

/** The first change of a rendered document, as a click on its edge selects it. */
const selectFirst = async (base: string, patch: string) => {
  const { signal } = new AbortController();

  const view = await loadDocument(
    0,
    guide,
    async () => base,
    async () => patch,
    signal,
  );

  const documents = {
    rendered: new Set([0]),
    loaded: new Map([[0, view]]),
    measured: new WeakMap<object, number>(),
    estimates: new Map<number, number>(),
  };

  const { blocks } = layout([guide], new Set(), new Map(), documents, [0]);
  const stops = stopsIn(blocks, 'split');

  const marks = partMarks({
    documents,
    cache: pageCache(async () => patch),
    diffOf: () => null,
    blocks: () => blocks,
    stops: () => stops,
    layout: () => 'split',
  });

  const [stop] = stops;
  const hunk = stop && (await marks.hunkOf(stop));
  const all = stop && (await marks.linesOf(stop));
  const found = hunk?.kind === 'blocks' ? await marks.linesIn([hunk]) : undefined;

  return { text: hunk?.kind === 'blocks' ? hunk.text : undefined, all, found };
};

test.each([
  ['a rule', 'One\n\nTwo\n', '@@ -1,3 +1,5 @@\n One\n \n+---\n+\n Two\n'],
  ['a code block', 'One\n\nTwo\n', '@@ -1,3 +1,7 @@\n One\n \n+```js\n+call();\n+```\n+\n Two\n'],
  [
    'a blank line in a code block',
    'One\n\n```js\none();\ntwo();\n```\n',
    '@@ -1,6 +1,7 @@\n One\n \n ```js\n one();\n+\n two();\n ```\n',
  ],
  ['text and a rule', 'One\n\nTwo\n', '@@ -1,3 +1,7 @@\n One\n \n+New text\n+\n+---\n+\n Two\n'],
])('selects every line of a change with %s in rendered Markdown', async (_, base, patch) => {
  const { all, found } = await selectFirst(base, patch);

  expect(all && countLines(all)).toBeGreaterThan(0);
  expect(found?.picked.map(({ lines }) => lines)).toEqual([all]);
});

test.each([
  [
    'the new text, without the removed words',
    'One old word\n',
    '@@ -1 +1 @@\n-One old word\n+One new word\n',
    'One new word',
  ],
  ['removed text', 'One\n\nGone\n', '@@ -1,3 +1 @@\n One\n-\n-Gone\n', 'Gone'],
  [
    'removed text with a blank line after it',
    'One\n\nGone\n\n\nTwo\n',
    '@@ -1,6 +1,3 @@\n One\n \n-Gone\n-\n-\n Two\n',
    'Gone',
  ],
  [
    'removed code when its fence also changes',
    '```js\na();\nb();\n```\n',
    '@@ -1,4 +1,3 @@\n-```js\n-a();\n+```ts\n b();\n ```\n',
    'a();',
  ],
  [
    'code with its blank line, without its fences',
    'One\n\nTwo\n',
    '@@ -1,3 +1,9 @@\n One\n \n+```js\n+a();\n+\n+b();\n+```\n+\n Two\n',
    'a();\n\nb();',
  ],
  [
    'text without the rule after it',
    'One\n\nTwo\n',
    '@@ -1,3 +1,7 @@\n One\n \n+New text\n+\n+---\n+\n Two\n',
    'New text',
  ],
])('copies %s from a rendered change', async (_, base, patch, copied) => {
  expect((await selectFirst(base, patch)).text).toBe(copied);
});

/** Two pages of code. The first change goes on from one page to the other. */
const codePages = [
  '--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,3 @@\n one\n+two\n+three\n',
  '--- a/a.ts\n+++ b/a.ts\n@@ -2,3 +4,5 @@\n+four\n five\n six\n+seven\n eight\n',
];

/** A file with the two pages. */
const openCode = () => {
  const file: FileEntry = {
    path: 'a.ts',
    label: 'Modified',
    kind: 'change',
    additions: 4,
    deletions: 0,
    first: 0,
    pages: [3, 5],
    stops: [
      [1, 2],
      [6, 7],
    ],
  };

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap<object, number>(),
    estimates: new Map<number, number>(),
  };

  const { blocks } = layout([file], new Set(), new Map(), documents, [0]);
  const stops = stopsIn(blocks, 'split');
  const cache = pageCache(async (page) => codePages[page] ?? '');

  const marks = partMarks({
    documents,
    cache,
    diffOf: (_, text) => parsePatchFiles(text)[0]?.files[0] ?? null,
    blocks: () => blocks,
    stops: () => stops,
    layout: () => 'split',
  });

  return { cache, marks, stops };
};

test('finds the last row of a change that goes on to another page, once that page is here', async () => {
  const { cache, marks, stops } = openCode();

  const endOfFirst = () => {
    const end = stops[0] && marks.endOf(stops[0]);

    return end && [end.block.page, end.row];
  };

  await cache.load(0);
  expect(endOfFirst()).toBeUndefined();

  await cache.load(1);
  expect(endOfFirst()).toEqual([1, 0]);
});

test.for([
  ['on one page', 0, 2, [0, 2]],
  ['on two pages', 1, 2, [1, 0]],
  ['with unchanged lines at the end', 1, 4, [1, 3]],
] as const)(
  'finds the first and last changed row that is selected %s',
  async ([, page, line, last]) => {
    const { marks } = openCode();

    const pages = page === 0 ? [0] : [0, 1];

    const found = await marks.linesIn([
      {
        kind: 'code',
        side: 'right',
        first: { page: 0, line: 0, offset: 0 },
        last: { page, line, offset: 1 },
        pages,
      },
    ]);

    expect(found && [found.first.block.page, found.first.row]).toEqual([0, 1]);
    expect(found && [found.last.block.page, found.last.row]).toEqual(last);
  },
);

test('stops at an unchanged block that a comment is about, and marks its lines', async () => {
  const lines = Array.from({ length: 24 }, (_, at) => (at % 2 === 0 ? `Text ${at + 1}` : ''));
  const base = lines.join('\n') + '\n';
  const top = '@@ -1,2 +1,2 @@\n-Text 1\n+New 1\n \n';
  const below = '@@ -12,5 +12,5 @@\n \n Text 13\n \n Text 15\n \n';
  const patches = [top, below];
  // The second line is the blank one below its paragraph.
  const file: FileEntry = { ...guide, pages: [2, 5], breaks: [1], commented: [[13, 14]] };
  const { signal } = new AbortController();

  const view = await loadDocument(
    0,
    file,
    async () => base,
    async (page) => patches[page] ?? '',
    signal,
  );

  const documents = {
    rendered: new Set([0]),
    loaded: new Map([[0, view]]),
    measured: new WeakMap<object, number>(),
    estimates: new Map<number, number>(),
  };

  const { blocks } = layout([file], new Set(), new Map(), documents, [0]);
  const stops = stopsIn(blocks, 'split');

  const marks = partMarks({
    documents,
    cache: pageCache(async () => ''),
    diffOf: () => null,
    blocks: () => blocks,
    stops: () => stops,
    layout: () => 'split',
  });

  const [, asked] = stops;

  expect(stops.map(({ line }) => line)).toEqual([1, 13]);
  expect(asked && (await marks.linesOf(asked))).toEqual({ old: [], new: [[13, 14]] });
  expect(asked && (await marks.hunkOf(asked))).toMatchObject({ kind: 'blocks', text: 'Text 13' });
  expect(asked && marks.endOf(asked)?.block).toBe(asked?.block);
});
