import { parsePatchFiles } from '@pierre/diffs';
import type { Hunk } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { countLines, noLines } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { Block, FileEntry } from '../layout/reviewLayout.ts';
import { stopList } from '../layout/stopList.ts';
import { pageCache } from '../pages/pageCache.ts';
import { loadDocument } from '../prose/prose.ts';
import { partMarks } from './partMarks.ts';
import type { PartMarks } from './partMarks.ts';

type Given = Pick<Parameters<typeof partMarks>[0], 'cache' | 'diffOf' | 'documents'>;

/** The marks of a review in two columns, with its changes. */
const marksOf = (drawn: Block[], given: Given) => {
  let blocks = drawn;

  const stops = stopList({
    blocks: () => blocks,
    startOf: () => 0,
    layout: () => 'split',
    parts: () => marks.parts(),
    rowsOn: (file, page) => marks.rowsOn(file, page),
  });

  const marks: PartMarks = partMarks({
    ...given,
    blocks: () => blocks,
    stops,
    regroup(change) {
      change();
      stops.renew();
    },
    layout: () => 'split',
  });

  /** Lays the review out again, as when a page turns out higher. */
  const layAgain = () => {
    blocks = structuredClone(blocks);
  };

  return { marks, stops, layAgain };
};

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

  const { marks, stops } = marksOf(blocks, {
    documents,
    cache: pageCache(async () => patch),
    diffOf: () => null,
  });

  const [stop] = stops.all();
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
  const cache = pageCache(async (page) => codePages[page] ?? '');

  const { marks, stops } = marksOf(blocks, {
    documents,
    cache,
    diffOf: (_, text) => parsePatchFiles(text)[0]?.files[0] ?? null,
  });

  return { cache, marks, stops };
};

test('says which changed lines of a change are viewed, also on its other page', async () => {
  const { marks, stops } = openCode();

  marks.set(new Set(), [{ index: 0, lines: { old: [], new: [[2, 3]] }, left: 2 }]);

  const [first] = stops.all();
  const whole = first && stops.wholeAt(first);
  const changed = whole ? await marks.changedBetween(whole.start, whole.end) : [];

  expect(changed.map(({ page, line, isViewed }) => [page, line, isViewed])).toEqual([
    [0, 1, true],
    [0, 2, true],
    [1, 0, false],
  ]);
});

test('finds the change of a line once its page is here, and none for a line that did not change', async () => {
  const { cache, marks } = openCode();
  const four = { side: 'right', page: 1, line: 0 } as const;

  expect(marks.changeAt(four)).toBeUndefined();

  await cache.load(1);

  expect(marks.changeAt(four)?.block.page).toBe(1);
  expect(marks.changeAt(four)?.row).toBe(0);
  expect(marks.changeAt({ ...four, line: 1 })).toBeUndefined();
});

test('finds the last row of a change that goes on to another page, once that page is here', async () => {
  const { cache, marks, stops } = openCode();

  const endOfFirst = () => {
    const [first] = stops.all();
    const end = first && marks.endOf(first);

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

  const { marks, stops } = marksOf(blocks, {
    documents,
    cache: pageCache(async () => ''),
    diffOf: () => null,
  });

  const [, asked] = stops.all();

  const lineNumbers = stops.all().map(({ line }) => line);

  expect(lineNumbers).toEqual([1, 13]);
  expect(asked && (await marks.linesOf(asked))).toEqual({ old: [], new: [[13, 14]] });
  expect(asked && (await marks.hunkOf(asked))).toMatchObject({ kind: 'blocks', text: 'Text 13' });
  expect(asked && marks.endOf(asked)?.block).toBe(asked?.block);
});

/** How the renderer puts two removed lines beside the first and the last of three added ones. */
const besideEachOther: Hunk['hunkContent'] = [
  { type: 'change', deletions: 1, deletionLineIndex: 0, additions: 1, additionLineIndex: 0 },
  { type: 'change', deletions: 0, deletionLineIndex: 1, additions: 1, additionLineIndex: 1 },
  { type: 'change', deletions: 1, deletionLineIndex: 1, additions: 1, additionLineIndex: 2 },
];

/** Four lines replaced by five on two pages. The second page is drawn with line 4 beside nothing. */
const openPaired = (viewed: Partial<Lines>) => {
  const file: FileEntry = {
    path: 'a.ts',
    label: 'Modified',
    kind: 'change',
    additions: 5,
    deletions: 4,
    first: 0,
    pages: [2, 3],
    stops: [[0, 1]],
    edits: [[0, 1, 4, 1, 5]],
  };

  const patches = [
    '--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-one\n-two\n+One\n+Two\n',
    '--- a/a.ts\n+++ b/a.ts\n@@ -3,2 +3,3 @@\n-three\n-four\n+Three\n+new\n+Four\n',
  ];

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap<object, number>(),
    estimates: new Map<number, number>(),
  };

  const { blocks } = layout([file], new Set(), new Map(), documents, [0]);
  const cache = pageCache(async (page) => patches[page] ?? '');

  const { marks, stops, layAgain } = marksOf(blocks, {
    documents,
    cache,
    diffOf: ({ page }, text) => {
      const diff = parsePatchFiles(text)[0]?.files[0] ?? null;
      const [hunk] = diff?.hunks ?? [];

      if (page === 1 && hunk) {
        hunk.hunkContent = besideEachOther;
      }

      return diff;
    },
  });

  marks.set(new Set(), [{ index: 0, lines: { ...noLines, ...viewed }, left: 1 }]);

  const starts = () => stops.all().map(({ block, row }) => [block.page, row]);

  return { cache, marks, stops, starts, layAgain };
};

test('marks a change only up to a viewed line that its next page shows', async () => {
  const { marks, stops, starts } = openPaired({ new: [[4, 4]] });
  const [first] = stops.all();

  expect(starts()).toEqual([[0, 0]]);
  expect(first && (await marks.linesOf(first))).toEqual({ old: [[1, 3]], new: [[1, 3]] });

  expect(starts()).toEqual([
    [0, 0],
    [1, 1],
    [1, 2],
  ]);
});

test('knows the whole change that marks parted, and what comes after it', async () => {
  const { marks, stops } = openPaired({ new: [[4, 4]] });
  const [first] = stops.all();

  expect(first && (await marks.changedIn(first))).toHaveLength(6);

  const parts = stops.all();
  const wholes = parts.map((part) => stops.wholeAt(part));

  expect(parts).toHaveLength(3);
  expect(wholes.map((whole) => whole?.parts)).toEqual(parts.map(() => [0, 1, 2]));
  expect(wholes[2]?.start.row).toBe(0);
  expect(wholes[2]?.after).toBe(0);

  const [whole] = wholes;
  const lines = whole ? await marks.changedBetween(whole.start, whole.end) : [];

  expect(lines).toHaveLength(9);
  expect(lines.filter(({ isViewed }) => isViewed)).toHaveLength(1);
});

test('finds what is left when a page moves where that starts', async () => {
  const { marks, starts } = openPaired({ old: [[1, 3]], new: [[1, 4]] });

  expect(starts()[1]).toEqual([1, 1]);
  expect(await marks.nextFrom(0, 0)).toBe(1);
  expect(starts()[1]).toEqual([1, 2]);
});

test('changes do not part or join when a page comes or goes', async () => {
  const { cache, marks, stops, starts } = openPaired({ new: [[4, 4]] });

  expect(starts()).toHaveLength(1);
  await cache.load(1);
  stops.renew();
  expect(starts()).toHaveLength(1);

  marks.pair();
  expect(starts()).toHaveLength(3);

  cache.clear();
  stops.renew();
  marks.pair();
  expect(starts()).toHaveLength(3);
});

test('selects a change only up to a viewed line that its next page shows', async () => {
  const { marks, stops } = openPaired({ new: [[4, 4]] });
  const [first] = stops.all();
  const hunk = first && (await marks.hunkOf(first));

  const ends = hunk?.kind === 'code' ? hunk.ranges.map(({ last }) => [last.page, last.line]) : [];

  expect(ends.length).toBeGreaterThan(0);
  expect(ends.every(([page, line]) => page === 1 && line === 0)).toBe(true);
});

test('a viewed change stays viewed when a page of it is not here', async () => {
  const { cache, marks, stops } = openPaired({ old: [[1, 4]], new: [[1, 5]] });
  const [first] = stops.all();

  expect(first && marks.isStopViewed(first)).toBe(false);
  await cache.load(0);
  expect(first && marks.isStopViewed(first)).toBe(true);
});

test('marks a change that is laid out again while its pages load', async () => {
  const { cache, marks, stops, layAgain } = openPaired({ old: [[1, 1]], new: [[1, 1]] });

  // Both pages say which lines are beside each other, so only the layout changes below.
  await Promise.all([cache.load(0), cache.load(1)]);
  marks.pair();
  cache.clear();

  const left = stops.all()[1];
  const lines = left && marks.linesOf(left);

  layAgain();
  expect(await lines).toEqual({ old: [[2, 4]], new: [[2, 5]] });
});
