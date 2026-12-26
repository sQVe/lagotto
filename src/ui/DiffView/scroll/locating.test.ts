import { parsePatchFiles } from '@pierre/diffs';
import { afterEach, expect, test, vi } from 'vitest';

import type { Layout } from '../layout/place.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { Documents, FileEntry } from '../layout/reviewLayout.ts';
import { stopsIn } from '../layout/stops.ts';
import { placeOf } from '../matchMarks.ts';
import type { Search } from '../matchMarks.ts';
import { pageCache } from '../pages/pageCache.ts';
import { loadDocument } from '../prose/prose.ts';
import { currentLine } from './currentLine.ts';
import { locating } from './locating.ts';

type Found = Search['lines'][number];

interface Options {
  readonly file?: FileEntry;
  readonly arrangement?: Layout;
  readonly documents?: Documents;
  /** The pages cannot be read. */
  readonly fails?: boolean;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const patchOf = (hunk: string) =>
  'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ ' + hunk + '\n';

/** Three replaced lines. In one column, the new ones are on a page of their own. */
const pages = [
  patchOf('-10,3 +20,3 @@\n-one\n-two\n-three\n+1\n+2\n+3'),
  patchOf('-10,3 +19,0 @@\n-one\n-two\n-three'),
  patchOf('-12,0 +20,3 @@\n+1\n+2\n+3'),
];

const code: FileEntry = {
  path: 'one.ts',
  label: 'Modified',
  kind: 'change',
  additions: 3,
  deletions: 3,
  first: 0,
  pages: [3],
  stops: [[0, 20]],
  unified: {
    first: 1,
    pages: [3, 3],
    stops: [[0, 20]],
    starts: {
      split: [[10, 20]],
      unified: [
        [10, 20],
        [13, 20],
      ],
    },
  },
};

const noDocuments = (): Documents => ({
  rendered: new Set(),
  loaded: new Map(),
  measured: new WeakMap(),
  estimates: new Map(),
});

/** Opens the editor at a match, and tells which line it gets. */
const opened = (
  found: Pick<Found, 'kind' | 'line' | 'places'>,
  { file = code, arrangement = 'split', documents = noDocuments(), fails = false }: Options = {},
) => {
  const { blocks } = layout([file], new Set(), new Map(), documents, [0], arrangement);
  const stops = stopsIn(blocks, arrangement);
  const search = { query: 'gone', lines: [{ file: 0, count: 1, ...found }], row: 0, nth: 0 };

  const places = currentLine({
    files: [file],
    documents,
    cache: pageCache(async (page) => {
      if (fails) {
        throw new Error('Offline');
      }

      return pages[page] ?? '';
    }),
    diffOf: (_, text) => parsePatchFiles(text)[0]?.files[0] ?? null,
    blocks: () => blocks,
    layout: () => arrangement,
    stopAt: () => stops[0],
  });

  return new Promise((resolve, reject) => {
    vi.stubGlobal('reportError', reject);

    const locate = locating({
      signal: new AbortController().signal,
      spot: { checkChosen: () => undefined, chosen: undefined, current: 0 },
      draw: () => undefined,
      reading: { matchPlace: () => placeOf(search, blocks, arrangement), now: () => stops[0] },
      places,
      searching: () => search,
      selected: () => [],
      report: (index, line) => {
        resolve([index, line]);
      },
    });

    locate(-1);
  });
};

const thirdLine = [
  [0, 2],
  [0, 2],
] as const;

test.for(['split', 'unified'] as const)(
  'opens the line that a removed match became, in %s',
  async (arrangement) => {
    const found = { kind: 'removed', line: 12, places: thirdLine } as const;

    expect(await opened(found, { arrangement })).toEqual([0, 22]);
    expect(await opened(found, { arrangement, fails: true })).toEqual([0, 20]);
  },
);

test('opens the line of a match that is in the file', async () => {
  expect(await opened({ kind: 'added', line: 21, places: thirdLine })).toEqual([0, 21]);
});

test('opens the paragraph of rendered Markdown that a removed match is in', async () => {
  const file = { ...code, path: 'guide.md', markdown: true, stops: [[0, 1]] as const };
  const { signal } = new AbortController();

  const view = await loadDocument(
    0,
    file,
    async () => 'The first word\n\nThe word is gone\n',
    async () =>
      '@@ -1,3 +1,3 @@\n-The first word\n+The first one\n \n-The word is gone\n+The word is new\n',
    signal,
  );

  const documents = { ...noDocuments(), rendered: new Set([0]), loaded: new Map([[0, view]]) };

  expect(await opened({ kind: 'removed', line: 3 }, { file, documents })).toEqual([0, 3]);
});
