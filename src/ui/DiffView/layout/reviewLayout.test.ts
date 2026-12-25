import { expect, test } from 'vitest';

import { rowHeights } from '../../../kit/style/rowHeights.ts';
import { gapStore } from '../gaps/gaps.ts';
import { compareDocuments } from '../prose/markdown.ts';
import { reconstruct } from '../prose/reconstruct.ts';
import {
  canvasHeight,
  canvasScale,
  dockedHeader,
  fileStart,
  layout,
  placeOfPart,
  scrollLanding,
  windowBlocks,
} from './reviewLayout.ts';

const never = () => Promise.withResolvers<never>().promise;

const files = Array.from({ length: 4 }, (_, index) => ({
  first: index,
  path: String(index),
  pages: [10],
  label: 'Modified',
  kind: 'change',
  additions: 10,
  deletions: 0,
}));

const plan = layout(files, new Set([1, 2]), new Map([[0, 200.25]]), {
  rendered: new Set(),
  loaded: new Map(),
  measured: new WeakMap(),
  estimates: new Map(),
});

test('starts the first body at zero and reserves one boundary per later file', () => {
  expect(plan.blocks[1]?.top).toBe(0);

  const boundary = rowHeights.fileHeader;

  expect(plan.headers.map(fileStart)).toEqual([
    0,
    200.25 + rowHeights.fileGap + boundary,
    200.25 + rowHeights.fileGap + 2 * boundary,
    200.25 + 2 * rowHeights.fileGap + 3 * boundary,
  ]);

  const lastBody = 10 * rowHeights.line;

  expect(plan.top).toBe(200.25 + 2 * rowHeights.fileGap + 3 * boundary + lastBody);
});

test('keeps the dock on the previous file until the incoming header fully passes', () => {
  for (const [index, top] of plan.headers.map(fileStart).entries()) {
    expect(dockedHeader(plan.headers, top)?.index).toBe(index);
    expect(dockedHeader(plan.headers, top)?.page).toBe(-1);
  }

  for (const [index, top] of plan.headers.map(fileStart).slice(1).entries()) {
    expect(dockedHeader(plan.headers, top - 0.01)?.index).toBe(index);
    expect(dockedHeader(plan.headers, top - rowHeights.fileHeader)?.index).toBe(index);
  }
});

test('finds the last header at the end of the document and handles empty reviews', () => {
  expect(dockedHeader(plan.headers, plan.top)?.index).toBe(3);
  expect(dockedHeader([], 0)).toBeUndefined();
  expect(fileStart(undefined)).toBe(0);
});

test('keeps the requested file when browser rounding lands before its start', () => {
  const scale = 40_379_500 / 29_999_538;
  const start = 8765 * 4038;
  const physical = Math.fround(start / scale);
  const landing = scrollLanding();

  expect(physical * scale).toBeLessThan(start);
  landing.record(physical, start);
  expect(landing.read(physical, scale, 40_379_500)).toBe(start);
});

test('keeps short reviews free of empty scroll range', () => {
  expect(canvasHeight(20, 703)).toBe(703);
  expect(canvasHeight(0, 703)).toBe(703);
  expect(canvasHeight(1010, 703)).toBe(1010);
});

test('allows for browser clamping and rounding at the last file', () => {
  const end = 60_000_000;
  const height = canvasHeight(end + 703, 703);

  expect(height).toBe(end + 703);

  for (const available of [29_999_297, 25_810_397, 22_368_915]) {
    const scale = canvasScale(height, 703, available);

    expect((available - 2) * scale).toBeGreaterThanOrEqual(end);
    expect(end / scale).toBeLessThanOrEqual(available);
  }

  expect(canvasScale(703, 703, 0)).toBe(1);
  expect(canvasScale(1010, 703, 307)).toBe(1);
});

test('keeps the exact requested row until the browser scrolls away from the rounded jump', () => {
  const landing = scrollLanding();
  const physical = 26_294_378;
  const logical = 52_590_001;

  landing.record(physical, logical);
  expect(landing.read(physical, 2, 60_000_000)).toBe(logical);
  expect(landing.read(physical, 2, 60_000_000)).toBe(logical);
  expect(landing.read(physical + 6, 2, 60_000_000)).toBe((physical + 6) * 2);
  expect(landing.read(physical, 2, 60_000_000)).toBe(physical * 2);
});

test('distinguishes neighboring file jumps that share a browser pixel', () => {
  const landing = scrollLanding();

  landing.record(29_999_294, 500_000_000);
  expect(landing.read(29_999_294, 16.67, 500_000_003)).toBe(500_000_000);
  landing.record(29_999_294, 500_000_000 - rowHeights.fileHeader);
  expect(landing.read(29_999_294, 16.67, 500_000_003)).toBe(500_000_000 - rowHeights.fileHeader);
});

test('discards an unreachable landing when the document shrinks', () => {
  const landing = scrollLanding();

  landing.record(0, 438);
  expect(landing.read(0, 1, 0)).toBe(0);
  expect(landing.read(0, 1, 600)).toBe(0);
  landing.record(241, 676);
  expect(landing.read(241, 1, 241)).toBe(241);
  landing.record(0, -20);
  expect(landing.read(0, 1, 241)).toBe(0);
});

test('preserves a reachable last file despite rounded physical scroll limits', () => {
  const landing = scrollLanding();

  landing.record(29_999_294, 500_000_000);
  expect(landing.read(29_999_294, 16.66667, 500_000_003)).toBe(500_000_000);
});

test('bridges adjacent Markdown code lines but stops at a new fence or folded gap', () => {
  const rows = compareDocuments(
    reconstruct('~~~\na\nlet b = 1\nc\n~~~\n~~~\nd\ne\n~~~\n', [
      '@@ -3 +3 @@\n-let b = 1\n+let b = 2\n',
    ]),
  );

  const view = { rows, visible: rows, passages: new Map(), expanded: new Set<number>() };

  const documents = {
    rendered: new Set([0]),
    loaded: new Map([[0, view]]),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const markers = () =>
    layout(files, new Set(), new Map(), documents)
      .blocks.filter((block) => block.row)
      .map((block) => block.codeContinuation);

  expect(markers()).toEqual([false, true, true, false, true]);

  const folded = rows[1];

  if (!folded) {
    throw new Error('Expected a code row');
  }

  folded.gap = { first: 1, last: 1, trailing: false };
  expect(markers()).toEqual([false, false, false, false, true]);
});

test('fractional anchor adjustments accumulate without rounding up each measurement', () => {
  const landing = scrollLanding();
  let top = 245;

  for (let step = 0; step < 12; step++) {
    const next = top + 0.25;
    const physical = Math.round(next);

    landing.record(physical, next);
    top = landing.read(physical, 1, 1000);
  }

  expect(top).toBe(248);
});

test('reserves one extra row for each hunk break until the page is measured', () => {
  const file = {
    first: 7,
    path: 'example',
    pages: [96, 2, 1, 3],
    breaks: [2, 3],
    gaps: [[1, 1, 0] as const, [100, 100, 5] as const, [110, 110, 1] as const, [112, 112] as const],
    kind: 'change',
    label: 'Modified',
    additions: 102,
    deletions: 0,
  };

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const readers = { old: never, hidden: never };
  const gaps = gapStore([file], never, readers, new AbortController().signal, () => undefined);
  const drawn = new Map([[10, 81]]);
  const result = layout([file], new Set(), drawn, documents, [0], 'split', gaps);

  const heights = result.blocks.slice(1).map((block) => block.height);

  expect(heights).toEqual([
    96 * rowHeights.line,
    2 * rowHeights.line,
    rowHeights.gap,
    rowHeights.line,
    rowHeights.gap,
    81,
  ]);
});

test('leaves out files that do not match and keeps the numbers of the rest', () => {
  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const narrowed = layout(files, new Set(), new Map(), documents, [1, 3]);
  const pages = narrowed.blocks.filter((block) => block.page >= 0);
  const height = 10 * rowHeights.line;

  expect(narrowed.headers.map((header) => header.index)).toEqual([1, 3]);
  expect(pages.map((block) => block.page)).toEqual([1, 3]);

  expect(Array.from(narrowed.starts)).toEqual([
    [1, 0],
    [3, height + rowHeights.fileGap + rowHeights.fileHeader],
  ]);
});

test('lists the code pages down the screen, without closed files or files left out', () => {
  const { pages } = layout(
    [
      { ...files[0]!, first: 0, pages: [1, 1] },
      { ...files[1]!, first: 2 },
      { ...files[2]!, first: 3 },
      { ...files[3]!, first: 4 },
    ],
    new Set([1]),
    new Map(),
    { rendered: new Set(), loaded: new Map(), measured: new WeakMap(), estimates: new Map() },
    [3, 1, 0],
  );

  expect(pages).toEqual([4, 0, 1]);
});

test('gives each open file a card and joins closed files next to each other', () => {
  const six = Array.from({ length: 6 }, (_, index) => ({
    ...files[0]!,
    first: 2 * index,
    pages: [1, 1],
  }));

  const { headers } = layout(six, new Set([1, 2, 3, 5]), new Map(), {
    rendered: new Set([4]),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  });

  const [, first, second, third, open] = headers.map(({ top }) => top);

  expect(headers.map(({ closed = false }) => closed)).toEqual([
    false,
    true,
    true,
    true,
    false,
    true,
  ]);

  expect(second).toBe(first! + rowHeights.fileHeader);
  expect(third).toBe(second! + rowHeights.fileHeader);
  expect(open).toBe(third! + rowHeights.fileHeader + rowHeights.fileGap);
});

test('keeps an open file without content apart from closed files', () => {
  const { headers } = layout(
    [files[0]!, { ...files[1]!, pages: [] }, files[2]!],
    new Set([0, 2]),
    new Map(),
    { rendered: new Set(), loaded: new Map(), measured: new WeakMap(), estimates: new Map() },
  );

  const step = rowHeights.fileHeader + rowHeights.fileGap;
  const [first] = headers.map(({ top }) => top);

  expect(headers.map(({ top }) => top - first!)).toEqual([0, step, 2 * step]);
  expect(headers.map(({ closed = false }) => closed)).toEqual([true, true, true]);
});

test('keeps every visible block and bounds overscan by scroll direction and code rows', () => {
  const large = Array.from({ length: 10 }, (_, index) => ({
    first: index,
    path: 'file-' + index + '.ts',
    pages: [40],
    label: 'Modified',
    kind: 'change',
    additions: 40,
    deletions: 0,
  }));

  const full = layout(large, new Set(), new Map(), {
    rendered: new Set(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  });

  const start = full.starts.get(5) ?? 0;

  const down = windowBlocks(
    full.blocks,
    { top: start, height: 720, direction: 1 },
    { behind: 600, ahead: 1200, maxCodeRows: 90 },
  );

  const downPages = full.blocks
    .slice(down.first, down.last + 1)
    .filter((block) => block.page >= 0)
    .map((block) => block.page);

  expect(downPages).toEqual([5, 6]);

  const up = windowBlocks(
    full.blocks,
    { top: start, height: 720, direction: -1 },
    { behind: 600, ahead: 1200, maxCodeRows: 90 },
  );

  const upPages = full.blocks
    .slice(up.first, up.last + 1)
    .filter((block) => block.page >= 0)
    .map((block) => block.page);

  expect(upPages).toEqual([4, 5]);
});

test('finds a page below the lines that were opened above it, and not at its gap', () => {
  const [file] = files;

  if (!file) {
    throw new Error('There is no file');
  }

  const block = { top: 0, height: 20, file, index: 0 };

  const blocks = [
    { ...block, page: 5, gap: 1 },
    { ...block, page: 90, gap: 1, rows: 20 },
    { ...block, page: 5, rows: 3 },
  ];

  expect(placeOfPart(blocks, 90)).toBe(1);
  expect(placeOfPart(blocks, 5)).toBe(2);
});
