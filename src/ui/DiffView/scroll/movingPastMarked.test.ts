import { expect, test } from 'vitest';

import { rowHeights } from '../../../kit/style/rowHeights.ts';
import { blockKey, layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { stopList } from '../layout/stopList.ts';
import type { Mounted } from '../mounted.ts';
import { currentStop } from '../partMarks/currentStop.ts';
import type { Chosen } from '../partMarks/currentStop.ts';
import { moving } from './moving.ts';

type Change = readonly [start: number, end: number];

interface Options {
  readonly isDrawn?: boolean;
  readonly length?: number | undefined;
  readonly marked?: Change;
  /** The first and last of the lines that were selected and marked, which can be apart. */
  readonly selected?: Change;
  /** How many more rows there are after the last marked line, before the line below it. */
  readonly rowsAfter?: number;
  /** Whether a comment takes those rows, and not the line itself, which wraps. */
  readonly isCommented?: boolean;
}

const rowHeight = rowHeights.line;
/** The first and last row of the change that is marked, unless a test marks another one. */
const short: Change = [25, 26];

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

/** Marks a change, with row 20 at the top of a screen of 20 rows, and goes on to another change. */
const goPast = (
  next: Change,
  {
    isDrawn = true,
    length = 200,
    marked = short,
    selected,
    rowsAfter = 0,
    isCommented = false,
  }: Options = {},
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
  const page = blocks.find((block) => block.page === 0);
  const code = page?.top ?? 0;
  const commented = { slot: { notes: isCommented ? [{}] : [] } } as unknown as Mounted;
  const startOf = (index: number) => starts.get(index) ?? 0;

  const node = {
    scrollTop: code + 20 * rowHeight,
    clientHeight: 20 * rowHeight,
  };

  /** How many more rows the marked change and the next one take than planned, as their lines wrap. */
  let wrapped = 0;
  let nextWrapped = 0;
  const spot: { chosen: Chosen | undefined; current: number } = { chosen: undefined, current: 0 };
  const stops = stopList({ blocks: () => blocks, startOf, layout: () => 'split' });

  const reading = currentStop({
    stops,
    mounted: new Map(page && [[blockKey(page), commented]]),
    blocks: () => blocks,
    startOf,
    layout: () => 'split',
    chosen: () => spot.chosen,
    active: () => spot.chosen?.index ?? spot.current,
    searching: () => undefined,
    rangeIn: () => undefined,
    depthOf: ({ row }) => {
      const inMarked = row > marked[0] ? wrapped : 0;
      const afterMarked = row > marked[1] ? rowsAfter : 0;
      const inNext = row > next[0] ? nextWrapped : 0;

      return (row + inMarked + afterMarked + inNext) * rowHeight;
    },
    rowHeight: () => rowHeight,
    scrollPosition: () => node.scrollTop,
    viewHeight: () => node.clientHeight,
    isStopViewed: () => false,
    bottomOf: ({ row }) => (row + 1) * rowHeight,
    isDrawn: () => isDrawn,
    spot: { isInLastScreen: false, isAtNewFile: false },
    isDrawing: () => false,
    endOf: (stop) => {
      const change = changes[stops.numberOf(stop)];

      return change && { block: stop.block, row: change[1] };
    },
  });

  const seek = (place: number) => {
    node.scrollTop = place;
  };

  /** Finds the place again after new heights, before and after the pages there are drawn. */
  const settle = () => {
    seek(reading.topFor(0));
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

  const lines = page &&
    selected && {
      first: { block: page, row: selected[0] },
      last: { block: page, row: selected[1] },
    };

  move.pastMarked(0, { change: changes.indexOf(marked), lines }, changes.indexOf(next));

  return {
    /** The first row of the change that is the current one now. */
    chosenRow: () => reading.chosen()?.row,
    topRow: () => (node.scrollTop - code) / rowHeight,
    wrapLines(rows: number) {
      wrapped = rows;
      settle();
    },
    wrapNext(rows: number) {
      nextWrapped = rows;
      settle();
    },
  };
};

test.for([
  ['stays when the next change is on screen with three lines below it', [35, 36], 20],
  ['scrolls when fewer lines would be below the next change', [36, 37], 22],
  ['shows both when the next change just fits', [37, 38], 22],
  ['shows the end of the marked change when they do not fit together', [38, 39], 23],
  ['shows all of a short marked change at the top edge', [40, 41], 25],
  ['goes to the next change when that cuts off a short marked change', [41, 42], 38],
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

test.for([
  ['shows the end of a long marked change', [2, 38], [42, 43], undefined, 27],
  ['shows three lines of a long marked change', [2, 38], [51, 52], undefined, 36],
  ['goes to the next change when fewer lines would be left', [2, 38], [52, 53], undefined, 49],
  ['goes to a next change that does not fit below it', [2, 38], [42, 59], undefined, 39],
  ['shows a marked line at the end of a long change', [2, 38], [53, 54], [38, 38], 38],
  ['goes to the next change when the marked line would be gone', [2, 38], [54, 55], [38, 38], 51],
  ['looks at the marked lines, not at the end of their change', [2, 38], [42, 43], [26, 28], 39],
  ['goes to a next change between marked lines', [2, 18], [42, 43], [18, 90], 39],
  ['shows a next change of which the first lines were marked too', [2, 38], [42, 45], [38, 43], 29],
] as const)('after a mark, the review %s', ([, marked, next, selected, row]) => {
  const { topRow } = goPast(next, { marked, ...(selected && { selected }) });

  expect(topRow()).toBe(row);
});

test('goes to the next change once wrapped lines push it off the screen, and stays there', () => {
  const { topRow, wrapLines, wrapNext } = goPast([35, 37]);

  wrapLines(1);
  expect(topRow()).toBe(22);

  wrapLines(2);
  expect(topRow()).toBe(23);

  wrapNext(4);
  expect(topRow()).toBe(34);

  wrapNext(0);
  expect(topRow()).toBe(34);
});

test('scrolls on when the next change turns out higher, and never back up', () => {
  const { topRow, wrapNext } = goPast([42, 43], { marked: [2, 38] });

  expect(topRow()).toBe(27);

  wrapNext(2);
  expect(topRow()).toBe(29);

  wrapNext(1);
  expect(topRow()).toBe(29);
});

test('does not scroll too far for good when the next change was guessed too high', () => {
  const { topRow, wrapNext } = goPast([42, 43], { marked: [2, 38], isDrawn: false });

  wrapNext(2);
  expect(topRow()).toBe(29);

  wrapNext(0);
  expect(topRow()).toBe(27);
});

test('counts every row of a wrapped last line, but not a comment below it', () => {
  const place = { marked: [2, 38], rowsAfter: 3 } as const;

  const wrapped = goPast([51, 52], place);
  const commented = goPast([51, 52], { ...place, isCommented: true });

  expect(wrapped.topRow()).toBe(39);
  expect(commented.topRow()).toBe(51);
});
