import { expect, test } from 'vitest';

import { rowHeights } from '../../../kit/style/rowHeights.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { stopList } from '../layout/stopList.ts';
import { currentStop } from '../partMarks/currentStop.ts';
import type { Chosen } from '../partMarks/currentStop.ts';
import { moving } from './moving.ts';

type Change = readonly [start: number, end: number];

const rowHeight = rowHeights.line;
/** The first and last row of the change that is marked. */
const marked: Change = [25, 26];

const fileWith = (changes: readonly Change[], length: number): FileEntry => ({
  path: 'a.ts',
  first: 0,
  pages: [length],
  stops: changes.map(([start]) => [start, start + 1]),
  label: 'Modified',
  kind: 'change',
  additions: 20,
  deletions: 0,
});

/**
 * Marks a change on rows 25 and 26, with row 20 at the top of a screen of 20 rows, and goes on to
 * another change.
 */
const goPast = (
  next: Change,
  { isDrawn = true, length = 200 }: { isDrawn?: boolean; length?: number | undefined } = {},
) => {
  const changes = [marked, next].toSorted(([one], [other]) => one - other);

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const plan = layout([fileWith(changes, length)], new Set(), new Map(), documents);
  const { blocks, starts } = plan;
  const code = blocks.find(({ page }) => page === 0)?.top ?? 0;
  const startOf = (index: number) => starts.get(index) ?? 0;

  const node = {
    scrollTop: code + 20 * rowHeight,
    clientHeight: 20 * rowHeight,
  };

  /** How many more rows the marked change takes than planned, because its lines wrap. */
  let wrapped = 0;
  const spot: { chosen: Chosen | undefined; current: number } = { chosen: undefined, current: 0 };
  const stops = stopList({ blocks: () => blocks, startOf, layout: () => 'split' });

  const reading = currentStop({
    stops,
    mounted: new Map(),
    blocks: () => blocks,
    startOf,
    layout: () => 'split',
    chosen: () => spot.chosen,
    current: () => spot.current,
    searching: () => undefined,
    rangeIn: () => undefined,
    depthOf: ({ row }) => (row > marked[0] ? row + wrapped : row) * rowHeight,
    rowHeight: () => rowHeight,
    scrollPosition: () => node.scrollTop,
    viewHeight: () => node.clientHeight,
    isStopViewed: () => false,
    isDrawn: () => isDrawn,
    endOf: (stop) => {
      const change = changes[stops.numberOf(stop)];

      return change && { block: stop.block, row: change[1] };
    },
  });

  const seek = (place: number) => {
    node.scrollTop = place;
  };

  const settle = () => {
    seek(reading.topFor(0));
  };

  const parts = {
    node,
    laid: { plan },
    spot,
    scroller: { seek },
    stops,
    reading,
    announcing: { tellChange: () => undefined, tellFile: () => undefined },
    screen: { draw: () => undefined, forget: () => undefined },
    cancelSwap: () => undefined,
    settling: { settle: () => undefined },
  };

  // SAFETY: Going on after a mark uses only these parts.
  const move = moving(parts as unknown as Parameters<typeof moving>[0]);

  move.pastMarked(0, changes.indexOf(marked), changes.indexOf(next));

  return {
    /** The first row of the change that is the current one now. */
    chosenRow: () => reading.chosen()?.row,
    topRow: () => (node.scrollTop - code) / rowHeight,
    wrapLines(rows: number) {
      wrapped = rows;
      settle();
    },
  };
};

test.for([
  ['stays when the next change is on screen with three lines below it', [35, 36], 20],
  ['scrolls when fewer lines would be below the next change', [36, 37], 22],
  ['shows both when the next change just fits', [37, 38], 22],
  ['goes to the next change when they do not fit together', [38, 39], 35],
  ['stays at the last line of the review, which has nothing below it', [38, 39], 20, 40],
  ['goes to a next change that is longer than the screen', [30, 60], 27],
  ['goes back to a change above the screen', [5, 6], 2],
] as const)('after a mark, the review %s', ([, next, row, length]) => {
  const { chosenRow, topRow } = goPast(next, { length });

  expect(topRow()).toBe(row);
  expect(chosenRow()).toBe(next[0]);
});

test('puts the marked change near the top while the page of the next one is not drawn', () => {
  const { topRow } = goPast([35, 36], { isDrawn: false });

  expect(topRow()).toBe(22);
});

test('goes to the next change once wrapped lines push it off the screen, and stays there', () => {
  const { topRow, wrapLines } = goPast([35, 37]);

  wrapLines(1);
  expect(topRow()).toBe(22);

  wrapLines(2);
  expect(topRow()).toBe(34);

  wrapLines(0);
  expect(topRow()).toBe(32);
});
