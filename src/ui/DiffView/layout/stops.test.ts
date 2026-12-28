import { expect, test } from 'vitest';

import type { Row } from '../prose/markdown.ts';
import type { DocumentView } from '../prose/prose.ts';
import { layout } from './reviewLayout.ts';
import type { Block, FileEntry } from './reviewLayout.ts';
import { firstStop, isPending, rowFrom, stopIn, stopsIn } from './stops.ts';
import type { Stop } from './stops.ts';

const entry = (file: Partial<FileEntry> & Pick<FileEntry, 'path' | 'first' | 'pages'>) => ({
  label: 'Modified',
  kind: 'change',
  additions: 1,
  deletions: 0,
  ...file,
});

const code = entry({
  path: 'code.ts',
  first: 0,
  pages: [96, 10, 20],
  breaks: [2],
  stops: [
    [3, 4],
    [95, 96],
    [96, 97],
    [109, 300],
  ],
});

const renamed = entry({ path: 'renamed.md', first: 3, pages: [1], markdown: true });
const guide = entry({ path: 'guide.md', first: 4, pages: [9], markdown: true, stops: [[0, 1]] });
const picture = entry({ path: 'a.png', first: 5, pages: [1], picture: true, stops: [[0, 0]] });
const files = [code, renamed, guide, picture];

const paragraph = (start: number, changed: boolean, style = 'p'): Row => ({
  start,
  end: start + 1,
  style,
  raw: '',
  parts: [],
  page: 0,
  editPages: [],
  changed,
  hidden: false,
});

const view = (visible: Row[]): DocumentView => ({
  rows: visible,
  visible,
  expanded: new Set(),
  passages: new Map(),
});

const blocksOf = ({
  listed,
  closed = [],
  loaded = [],
}: {
  listed: number[];
  closed?: number[];
  loaded?: [number, DocumentView][];
}) =>
  layout(
    files,
    new Set(closed),
    new Map(),
    {
      rendered: new Set([1, 2, 3]),
      loaded: new Map(loaded),
      measured: new WeakMap(),
      estimates: new Map(),
    },
    listed,
  ).blocks;

const describe = (stops: readonly Stop[]) =>
  stops.map(({ block, row, line }) => [block.file.path, block.page, row, line]);

const inCode = [
  ['code.ts', 0, 3, 4],
  ['code.ts', 0, 95, 96],
  ['code.ts', 1, 0, 97],
  ['code.ts', 2, 3, 300],
];

test('J and K follow the files listed, in their order, and stop at the ends', () => {
  const all = stopsIn(blocksOf({ listed: [3, 0] }), 'split');

  expect(describe(all)).toEqual([['a.png', 5, 0, 0], ...inCode]);
  expect(stopsIn(blocksOf({ listed: [] }), 'split')).toEqual([]);
});

test('closed files and files without a change to show have no stops', () => {
  const blocks = blocksOf({ listed: [0, 1, 2, 3], closed: [0, 2] });

  expect(describe(stopsIn(blocks, 'split'))).toEqual([['a.png', 5, 0, 0]]);
});

test('each changed part of rendered Markdown is a stop once it has loaded', () => {
  const rows = [
    paragraph(0, false),
    paragraph(1, true),
    paragraph(2, true),
    paragraph(3, true, 'metadata'),
    paragraph(4, false),
    paragraph(5, true),
  ];

  const before = stopsIn(blocksOf({ listed: [2] }), 'split');
  const after = stopsIn(blocksOf({ listed: [2], loaded: [[2, view(rows)]] }), 'split');

  expect(before.map(isPending)).toEqual([true]);
  expect(after.map(isPending)).toEqual([false, false]);
  expect(after.map(({ block }) => block.row)).toEqual([rows[1], rows[5]]);
  expect(after.map(({ line }) => line)).toEqual([2, 6]);
});

test('viewed blocks in the middle of a rendered change make three of it', () => {
  const rows = [1, 2, 3, 4].map((start) => {
    const row = paragraph(start, true);

    // The third block shows no line of its own, so it stays with the one above it.
    row.lines = { old: [], new: start === 3 ? [] : [[start + 1, start + 1]] };

    return row;
  });

  const blocks = blocksOf({ listed: [2], loaded: [[2, view(rows)]] });

  const startsWith = (...viewed: [number, number][]) =>
    stopsIn(blocks, 'split', new Map([[2, { old: [], new: viewed }]])).map(({ line }) => line);

  expect(startsWith([3, 3])).toEqual([2, 3, 5]);
  expect(startsWith([2, 5])).toEqual([2]);
  expect(startsWith()).toEqual([2]);
});

test('a part of rendered Markdown that is only removed keeps its old line', () => {
  const rows: Row[] = [
    { ...paragraph(1, true), block: 'del' },
    paragraph(2, false),
    { ...paragraph(4, true), block: 'del' },
    { ...paragraph(3, true), block: 'ins' },
  ];

  const stops = stopsIn(blocksOf({ listed: [2], loaded: [[2, view(rows)]] }), 'split');

  expect(stops.map(({ line, removed }) => [line, removed])).toEqual([
    [2, 2],
    [4, undefined],
  ]);
});

test('a picture is known to be one stop before it has loaded', () => {
  const [stop] = stopsIn(blocksOf({ listed: [3] }), 'split');

  expect(stop && isPending(stop)).toBe(false);
});

const linesAt = (...lines: number[]) => lines.map((line) => ({ line }));

test('finds the same change in a layout that joins it with the one above', () => {
  expect(stopIn(linesAt(1), { line: 23 })).toBe(0);
  expect(stopIn(linesAt(1, 23), { line: 1 })).toBe(0);
  expect(stopIn(linesAt(1, 23), { line: 23 })).toBe(1);
});

test('finds a part with only removed lines by its old line', () => {
  const parts = [
    { line: 1 },
    ...[5, 8, 12].map((removed) => ({ line: 10, removed })),
    { line: 23 },
  ];

  expect(stopIn(parts, { line: 10 })).toBe(1);
  expect(stopIn(parts, { line: 10, removed: 5 })).toBe(1);
  expect(stopIn(parts, { line: 10, removed: 12 })).toBe(3);
});

test('searches the stops from any point, also past both ends', () => {
  const stops = stopsIn(blocksOf({ listed: [0] }), 'split');
  const before = (line: number) => firstStop(stops, (stop) => stop.line < line);

  expect([0, 4, 5, 97, 300, 301].map(before)).toEqual([0, 0, 1, 2, 3, 4]);
  expect(firstStop([], () => true)).toBe(0);
});

test('a change covers the rows from its stop on, also on later pages', () => {
  const blocks = blocksOf({ listed: [0] }).filter(({ page }) => page >= 0);
  const [, second] = stopsIn(blocks, 'split');
  const rows = blocks.map((block: Block) => rowFrom(second, block));

  expect(rows).toEqual([95, 0, 0]);
  expect(blocks.map((block) => rowFrom(undefined, block))).toEqual([Infinity, Infinity, Infinity]);
});

const count = (blocks: Block[]) => stopsIn(blocks, 'split').length;

test('finds no change in lines that the reader opened', () => {
  const [change, ...rest] = blocksOf({ listed: [0] }).filter(({ page }) => page >= 0);
  const opened = change && { ...change, page: 40, gap: 0 };

  const headers = blocksOf({ listed: [0] }).filter(({ page }) => page < 0);
  const plain = [...headers, ...(change ? [change] : []), ...rest];
  const withOpened = [...headers, ...(opened ? [opened] : []), ...plain.slice(headers.length)];

  expect(count(withOpened)).toBe(count(plain));
});
