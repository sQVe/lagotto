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
