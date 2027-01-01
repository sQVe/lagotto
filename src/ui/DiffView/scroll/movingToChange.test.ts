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
  /** Goes on with J or K, which mark nothing. */
  readonly isStep?: boolean;
  /** Whether the pages that say where the changes end are still to be read. */
  readonly isUnread?: boolean;
  /** How many rows higher the next change is, in the other of two columns that are not level. */
  readonly raised?: number;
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

/**
 * Marks a change, with row 20 at the top of a screen of 20 rows, and goes on to another change. A
 * step only goes on.
 */
const goPast = (
  next: Change,
  {
    isDrawn = true,
    length = 200,
    marked = short,
    selected,
    rowsAfter = 0,
    isCommented = false,
    isStep = false,
    isUnread = false,
    raised = 0,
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
  /** How many rows a comment below the next change takes. */
  let noted = 0;
  let isRead = !isUnread;
  const isInNext = (row: number) => row >= next[0] && row <= next[1];

  const spot: { chosen: Chosen | undefined; current: number; checkChosen: () => void } = {
    chosen: undefined,
    current: 0,
    checkChosen: () => undefined,
  };

  const viewedParts = new Map();

  const stops = stopList({
    blocks: () => blocks,
    startOf,
    layout: () => 'split',
    parts: () => viewedParts,
    rowsOn: () => undefined,
  });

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
      const afterNext = row > next[1] ? noted : 0;

      const higher = isInNext(row) ? raised : 0;

      return (row - higher + inMarked + afterMarked + inNext + afterNext) * rowHeight;
    },
    isLevel: () => raised === 0,
    rowHeight: () => rowHeight,
    scrollPosition: () => node.scrollTop,
    viewHeight: () => node.clientHeight,
    isStopViewed: () => false,
    bottomOf: ({ row }) => (row + 1 - (isInNext(row) ? raised : 0)) * rowHeight,
    noteEndOf: ({ row }) => (row + 1 - (isInNext(row) ? raised - noted : 0)) * rowHeight,
    isDrawn: () => isDrawn,
    spot: { isInLastScreen: false, isAtNewFile: false },
    isDrawing: () => false,
    endOf: (stop) => {
      const change = isRead ? changes[stops.numberOf(stop)] : undefined;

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
    marks: { pair: () => undefined },
    reading,
    announcing: {
      tellChange: () => undefined,
      tellFile: () => undefined,
      passOver: () => undefined,
    },
    screen: { draw: () => undefined, forget: () => undefined },
    cancelSwap: () => undefined,
    clearSelection: () => undefined,
    settling: {
      settle: () => {
        reading.keepDepth();
      },
    },
  };

  // SAFETY: Going on from a change uses only these parts.
  const move = moving(parts as unknown as Parameters<typeof moving>[0]);

  const lines = page &&
    selected && {
      first: { block: page, row: selected[0] },
      last: { block: page, row: selected[1] },
    };

  const from = changes.indexOf(marked);
  const to = changes.indexOf(next);

  if (isStep) {
    move.toChange(0, from, false);
    const direction = to > from ? 1 : -1;

    move.step(direction);
  } else {
    move.pastMarked(0, { change: from, lines }, to);
  }

  return {
    /** The first row of the change that is the current one now. */
    chosenRow: () => reading.chosen()?.row,
    topRow: () => (node.scrollTop - code) / rowHeight,
    wrapLines(rows: number) {
      wrapped = rows;
      settle();
    },
    center: move.center,
    commentOnNext(rows: number) {
      noted = rows;
      settle();
    },
    readPages() {
      isRead = true;
      settle();
    },
    resize(rows: number) {
      node.clientHeight = rows * rowHeight;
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

test('after a mark, the review goes up to a next change that is higher in the other column', () => {
  const { chosenRow, topRow } = goPast([48, 49], { marked: [44, 45], raised: 30 });

  expect(topRow()).toBe(15);
  expect(chosenRow()).toBe(48);
});

test('after a mark, the review shows the comment below a next change in another column', () => {
  const { commentOnNext, topRow } = goPast([40, 41], { raised: 3 });

  expect(topRow()).toBe(22);
  commentOnNext(2);
  expect(topRow()).toBe(24);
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

test.for([
  ['J stays with just eight lines below the next change', [30, 31], 20],
  ['J scrolls until eight lines are below the next change', [31, 32], 21],
  ['J scrolls down no further than a change far below needs', [150, 151], 140],
  ['J needs no lines below the last line of the review', [38, 39], 20, 40],
  ['J shares the room around a change that nearly fills the screen', [42, 53], 38],
  ['J shows all of a change that just fits on the screen', [42, 59], 41],
  ['J puts a change longer than the screen near the top', [42, 62], 39],
  ['K scrolls until eight lines are above the previous change', [23, 24], 15],
  ['K scrolls up no further than a change far above needs', [10, 11], 2],
  ['K does not scroll past the start of the file', [3, 4], 0],
] as const)('%s', ([, next, row, length]) => {
  const { chosenRow, topRow } = goPast(next, { length, isStep: true });

  expect(topRow()).toBe(row);
  expect(chosenRow()).toBe(next[0]);
});

test('K stays with just eight lines above the previous change', () => {
  const { topRow } = goPast([28, 29], { marked: [35, 36], isStep: true });

  expect(topRow()).toBe(20);
});

test('after J, a change stays where it is on screen when lines above it turn out higher', () => {
  const { topRow, wrapLines } = goPast([30, 31], { isStep: true });

  wrapLines(4);

  expect(topRow()).toBe(24);
});

test('after J, a change stays where it is on screen when a comment below it grows', () => {
  const { topRow, commentOnNext } = goPast([31, 32], { isStep: true });

  commentOnNext(12);

  expect(topRow()).toBe(21);
});

test('after J to a change far below, a higher window does not move it', () => {
  const { topRow, resize } = goPast([150, 151], { isStep: true });

  resize(30);

  expect(topRow()).toBe(140);
});

test('J puts a change near the top when nobody knows yet where it ends', () => {
  const { topRow } = goPast([42, 90], { isStep: true, isUnread: true });

  expect(topRow()).toBe(39);
});

test('J scrolls no further than it has to once it is known where the change ends', () => {
  const { topRow, readPages } = goPast([42, 43], { isStep: true, isUnread: true });

  readPages();

  expect(topRow()).toBe(32);
});

test('J stays at the last change of a file that fits, also when nobody knows yet where it ends', () => {
  const { topRow } = goPast([28, 29], { isStep: true, isUnread: true, length: 32 });

  expect(topRow()).toBe(20);
});

test.for([
  ['puts a change in the middle', [101, 104], 93],
  ['stops at the start of the review', [3, 4], 0],
  ['puts a change longer than the screen near the top', [100, 140], 97],
] as const)('centering %s', ([, next, row]) => {
  const { center, chosenRow, topRow } = goPast(next, { isStep: true });

  center();

  expect(topRow()).toBe(row);
  expect(chosenRow()).toBe(next[0]);
});

test('a centered change stays in the middle when lines above it turn out higher', () => {
  const { center, topRow, wrapLines } = goPast([101, 104], { isStep: true });

  center();
  wrapLines(4);

  expect(topRow()).toBe(97);
});

test('a change is centered again once it is known where it ends, and then stays there', () => {
  const { center, commentOnNext, readPages, topRow } = goPast([101, 104], {
    isStep: true,
    isUnread: true,
  });

  center();
  expect(topRow()).not.toBe(93);

  readPages();
  expect(topRow()).toBe(93);

  commentOnNext(12);
  expect(topRow()).toBe(93);
});
