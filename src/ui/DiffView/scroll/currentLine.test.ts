import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { stopsIn } from '../layout/stops.ts';
import { pageCache } from '../pages/pageCache.ts';
import { loadDocument } from '../prose/prose.ts';
import type { Selected } from '../selection/selection.ts';
import { currentLine } from './currentLine.ts';

const entry = (path: string, first: number, more: Partial<FileEntry>): FileEntry => ({
  path,
  label: 'Modified',
  kind: 'change',
  additions: 1,
  deletions: 1,
  first,
  pages: [4],
  ...more,
});

const patchOf = (hunk: string) =>
  'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ ' + hunk + '\n';

const pages = [
  patchOf('-10,4 +20,3 @@\n same\n-gone\n-changed\n+new\n same'),
  patchOf('-40,3 +49,0 @@\n-a\n-b\n-c'),
];

const code = [
  entry('one.ts', 0, { stops: [[1, 21]] }),
  entry('two.ts', 1, { pages: [3], stops: [[0, 50]] }),
  entry('mode.sh', 2, { pages: [], stops: [] }),
];

const noDocuments = () => ({
  rendered: new Set<number>(),
  loaded: new Map(),
  measured: new WeakMap<object, number>(),
  estimates: new Map<number, number>(),
});

const start = (files: FileEntry[], documents = noDocuments(), fails = false) => {
  const listed = Array.from(files.keys());
  const { blocks } = layout(files, new Set(), new Map(), documents, listed, 'split');
  const stops = stopsIn(blocks, 'split');

  const places = currentLine({
    files,
    documents,
    cache: pageCache(async (page) => {
      if (fails) {
        throw new Error('Offline');
      }

      return pages[page] ?? '';
    }),
    diffOf: (_, text) => parsePatchFiles(text)[0]?.files[0] ?? null,
    blocks: () => blocks,
    layout: () => 'split',
    stopAt: ({ block }) => stops.find((stop) => stop.block === block),
  });

  return { places, stops, blocks };
};

const lines = (side: 'left' | 'right', page: number, first: number, last: number): Selected => ({
  kind: 'code',
  side,
  first: { page, line: first, offset: 0 },
  last: { page, line: last, offset: Infinity },
  pages: [page],
});

test.for([
  ['an added line', [lines('right', 0, 1, 2)], { index: 0, line: 21 }],
  ['a removed line', [lines('left', 0, 1, 1)], { index: 0, line: 21 }],
  ['only removed lines', [lines('left', 1, 1, 2)], { index: 1, line: 50 }],
  [
    'the highest of several parts',
    [lines('left', 1, 0, 0), lines('right', 0, 2, 2)],
    { index: 0, line: 22 },
  ],
] as const)('opens %s of a selection', async ([, selected, place]) => {
  const { places } = start(code);

  expect(await places.inSelection(selected)).toEqual(place);
});

test('leaves out what is selected in another file', async () => {
  const { places } = start(code);
  const selected = [lines('right', 0, 0, 0), lines('left', 1, 0, 0)];
  const { places: offline } = start(code, undefined, true);

  expect(await places.inSelection(selected, 1)).toEqual({ index: 1, line: 50 });
  expect(await places.inSelection(selected, 2)).toBeUndefined();
  await expect(offline.inSelection(selected)).rejects.toThrow('Off');
});

test('opens the current change, or else the first one of the file or its first line', () => {
  const { places, stops } = start(code);

  expect(stops.map(places.atStop)).toEqual([
    { index: 0, line: 21 },
    { index: 1, line: 50 },
  ]);

  expect(code.map((_, index) => places.inFile(index).line)).toEqual([21, 50, 1]);
});

const guide = entry('guide.md', 0, { markdown: true, stops: [[0, 3]] });

test.for([
  [
    'an edited paragraph',
    'One\n\nold word here\n',
    '@@ -1,3 +1,3 @@\n One\n \n-old word here\n+new word here\n',
    3,
  ],
  ['a removed paragraph', 'One\n\nGone\n\nTwo\n', '@@ -1,5 +1,3 @@\n One\n \n-Gone\n-\n Two\n', 3],
  ['a removed last paragraph', 'One\n\nGone\n', '@@ -1,3 +1 @@\n One\n-\n-Gone\n', 2],
] as const)('opens %s of rendered Markdown', async ([, base, patch, line]) => {
  const { signal } = new AbortController();

  const view = await loadDocument(
    0,
    guide,
    async () => base,
    async () => patch,
    signal,
  );

  const documents = { ...noDocuments(), rendered: new Set([0]), loaded: new Map([[0, view]]) };
  const { places, stops, blocks } = start([guide], documents);
  const changed = blocks.flatMap(({ row }) => (row?.changed === true ? row : []));

  expect(stops.map(places.atStop)).toEqual([{ index: 0, line }]);

  expect(await places.inSelection([{ kind: 'blocks', blocks: changed, text: '' }])).toEqual({
    index: 0,
    line,
  });
});
