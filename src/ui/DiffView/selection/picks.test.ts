import { expect, test } from 'vitest';

import type { Side } from '../layout/place.ts';
import type { Row } from '../prose/markdown.ts';
import { wholeLines } from './codeRange.ts';
import type { CodeRange, RowPlace } from './codeRange.ts';
import { pickedText } from './copiedText.ts';
import { dropRow, pickLines, toggleHunk } from './picks.ts';
import type { Pick } from './picks.ts';

const pages = [2, 0, 1];
const at = (page: number, line: number) => ({ page, line });

const lines = (side: Side, first: readonly [number, number], last: readonly [number, number]) =>
  wholeLines(side, at(...first), at(...last));

const line = (side: Side, page: number, number: number) =>
  pickLines(
    lines(side, [page, number], [page, number]),
    lines(side, [page, number], [page, number]),
    pages,
  );

const code = (...ranges: readonly CodeRange[]): Pick => ({ kind: 'code', ranges });

/** Each range as its version and its first and last page and line. */
const show = (picks: readonly Pick[] | undefined) =>
  picks?.map((pick) =>
    pick.kind === 'blocks'
      ? pick.text
      : pick.ranges
          .map(({ side, first, last }) => [side, first.page, first.line, last.page, last.line])
          .join(' '),
  );

const place = (
  side: Side,
  page: number,
  above: number,
  below: number,
  isIn = true,
  isLast = false,
): RowPlace => ({
  side,
  isIn,
  above: at(page, above),
  below: at(page, below),
  isLast,
});

test('takes a row out of a hunk in both versions', () => {
  const hunk = code(lines('left', [0, 2], [0, 6]), lines('right', [0, 2], [0, 7]));
  const places = [place('left', 0, 3, 5), place('right', 0, 4, 6, false)];

  expect(show(dropRow([hunk], places, pages))).toEqual([
    'left,0,2,0,3 left,0,5,0,6 right,0,2,0,4 right,0,6,0,7',
  ]);
});

test('takes an added row out of the old version too, where only its place is', () => {
  const hunk = code(lines('left', [0, 2], [0, 6]), lines('right', [0, 2], [0, 7]));
  const places = [place('left', 0, 3, 4, false), place('right', 0, 4, 6)];

  expect(show(dropRow([hunk], places, pages))).toEqual([
    'left,0,2,0,3 left,0,4,0,6 right,0,2,0,4 right,0,6,0,7',
  ]);
});

test('takes the last line away with its pick, and leaves other picks alone', () => {
  const picks = [line('right', 0, 4), line('left', 0, 4), line('right', 1, 4)];
  const places = [place('left', 0, 3, 5, false), place('right', 0, 3, 5)];

  expect(show(dropRow(picks, places, pages))).toEqual(['left,0,4,0,4', 'right,1,4,1,4']);
});

test('finds no pick for a line that is only selected in the other version', () => {
  const places = [place('left', 0, 3, 5, false), place('right', 0, 3, 5)];

  expect(dropRow([line('left', 0, 4)], places, pages)).toBeUndefined();
});

test('takes a line out of the middle page of a long range', () => {
  const picks = [code(lines('right', [2, 8], [1, 3]))];

  expect(show(dropRow(picks, [place('right', 0, 0, 2)], pages))).toEqual([
    'right,2,8,0,0 right,0,2,1,3',
  ]);
});

test('leaves nothing when the last line of one page and the first of the next go away', () => {
  const picks = [code(lines('right', [0, 4], [1, 0]))];
  const last = place('right', 0, 3, 5, true, true);
  const first = place('right', 1, -1, 1);

  expect(dropRow(dropRow(picks, [first], pages) ?? [], [last], pages)).toEqual([]);
  expect(dropRow(dropRow(picks, [last], pages) ?? [], [first], pages)).toEqual([]);
});

test('adds a hunk, and takes it out when all of it is picked', () => {
  const hunk = {
    kind: 'code',
    ranges: [lines('left', [0, 2], [0, 3]), lines('right', [0, 2], [0, 4])],
  } as const;

  const other = line('right', 0, 9);
  const added = toggleHunk([other], hunk, pages);

  expect(show(added)).toEqual(['right,0,9,0,9', 'left,0,2,0,3 right,0,2,0,4']);
  expect(toggleHunk(added, hunk, pages)).toEqual([other]);
});

test('adds the rest of a hunk of which only some lines are picked', () => {
  const hunk = { kind: 'code', ranges: [lines('right', [0, 2], [0, 4])] } as const;

  expect(show(toggleHunk([line('right', 0, 3)], hunk, pages))).toEqual([
    'right,0,3,0,3',
    'right,0,2,0,4',
  ]);
});

test('takes a hunk out of a range that goes past it', () => {
  const hunk = { kind: 'code', ranges: [lines('right', [0, 2], [0, 4])] } as const;
  const range = code(lines('right', [2, 5], [0, 9]));

  expect(show(toggleHunk([range], hunk, pages))).toEqual(['right,2,5,0,1 right,0,5,0,9']);
});

const row = (page: number): Row => ({
  start: 0,
  end: 1,
  style: 'p',
  parts: [],
  editPages: [page],
  page,
  raw: '',
  changed: true,
  hidden: false,
});

test('adds the blocks of a change and takes them out again', () => {
  const hunk = { kind: 'blocks', blocks: [row(1), row(2)], text: 'Two' } as const;
  const added = toggleHunk([line('right', 0, 3)], hunk, pages);

  expect(show(added)).toEqual(['right,0,3,0,3', 'Two']);
  expect(show(toggleHunk(added, hunk, pages))).toEqual(['right,0,3,0,3']);
});

const sources = [
  '@@ -1,4 +1,4 @@\n zero\n-old one\n-old two\n+new one\n three\n+four\n',
  '@@ -9,2 +9,1 @@\n nine\n-ten\n',
  '@@ -1,1 +1,1 @@\n top\n',
];

const copy = async (picks: readonly Pick[], places: readonly (number | Row)[] = pages) =>
  pickedText(picks, { pages, read: async (page) => sources[page] ?? '' }, (part) =>
    places.indexOf(part),
  );

test('copies picks down the screen, each line once', async () => {
  const picks = [
    line('left', 1, 1),
    line('right', 0, 3),
    line('left', 0, 1),
    line('right', 2, 0),
    code(lines('right', [0, 2], [0, 3])),
  ];

  expect(await copy(picks)).toBe('top\nold one\nthree\nfour\nten');
});

test('copies the new version of a hunk also when a row is taken out of it', async () => {
  const ranges = [
    lines('left', [0, 1], [0, 1]),
    lines('left', [0, 3], [0, 3]),
    lines('right', [0, 1], [0, 3]),
  ];

  expect(await copy([code(...ranges)])).toBe('new one\nthree\nfour');
});

test('copies blocks of a document between the code above and below them', async () => {
  const block = row(7);

  const picks = [
    { kind: 'blocks', blocks: [block], text: 'Prose' } as const,
    line('right', 1, 0),
    line('right', 2, 0),
  ];

  expect(await copy(picks, [2, block, 0, 1])).toBe('top\nProse\nnine');
});
