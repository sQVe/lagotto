import { expect, test } from 'vitest';

import { rowHeights } from '../../../kit/style/rowHeights.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { stopList } from '../layout/stopList.ts';
import { currentStop } from '../partMarks/currentStop.ts';
import { announcing } from './announcing.ts';
import { moving } from './moving.ts';
import type { ReadingSpot } from './readingSpot.ts';

const rowHeight = rowHeights.line;

const entry = (path: string, first: number, rows: readonly number[]): FileEntry => ({
  path,
  first,
  pages: [40],
  stops: rows.map((row) => [row, row + 1]),
  label: 'Modified',
  kind: 'change',
  additions: rows.length,
  deletions: 0,
});

/** A new version of a review, where J put the second change of the first file near the top. */
const loadAgain = (
  older: Parameters<typeof moving>[0]['older'],
  {
    listed = [0, 1],
    loading = [],
    viewed = [],
  }: {
    readonly listed?: readonly number[];
    /** The first lines of the changes that are viewed. */
    readonly viewed?: readonly number[];
    /** The files whose preview still has to load. */
    readonly loading?: readonly number[];
  } = {},
) => {
  const files = [entry('a.ts', 0, [5, 10, 15]), entry('b.ts', 1, [5, 10])];

  const documents = {
    rendered: new Set(loading),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const plan = layout(files, new Set(), new Map(), documents, listed);
  const { blocks, starts } = plan;
  const startOf = (index: number) => starts.get(index) ?? 0;
  const node = { scrollTop: startOf(0) + 7 * rowHeight, clientHeight: 400 };

  /** The file that the page was told of last, and the lines that a screen reader said. */
  const told: { file?: number; lines: number[]; followed?: number } = { lines: [] };

  // SAFETY: Moving only sets what is chosen, and nobody scrolls here.
  const spot: ReadingSpot = {
    chosen: undefined,
    current: 0,
    reached: 0,
    active: () => spot.chosen?.index ?? spot.reached,
    checkChosen: () => undefined,
    letGo() {
      spot.chosen = undefined;
    },
    stopSettling: () => undefined,
  } as ReadingSpot;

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
    mounted: new Map(),
    blocks: () => blocks,
    startOf,
    layout: () => 'split',
    chosen: () => spot.chosen,
    active: spot.active,
    searching: () => undefined,
    rangeIn: () => undefined,
    depthOf: ({ row }) => row * rowHeight,
    isLevel: () => true,
    rowHeight: () => rowHeight,
    scrollPosition: () => node.scrollTop,
    viewHeight: () => node.clientHeight,
    isStopViewed: ({ line }) => viewed.includes(line),
    endOf: () => undefined,
    bottomOf: ({ block, row }) => (block.rows === undefined ? block.height : (row + 1) * rowHeight),
    noteEndOf: ({ row }) => (row + 1) * rowHeight,
    isDrawn: () => true,
    isDrawing: () => false,
    spot: { isInLastScreen: false, isAtNewFile: false },
  });

  const announce = announcing({
    // SAFETY: Only the data attributes are read.
    root: { dataset: {} } as HTMLElement,
    mounted: new Map(),
    spot,
    reading,
    changes: { show: () => undefined },
    report: {
      active(index) {
        told.file = index;
      },
      reached(_, line) {
        told.lines.push(line);
      },
    },
  });

  const move = moving({
    older,
    // SAFETY: Only its place and height are read.
    node: node as HTMLElement,
    laid: { plan },
    spot,
    scroller: {
      maximum: () => plan.top - node.clientHeight,
      scrollPosition: () => node.scrollTop,
      viewHeight: () => node.clientHeight,
      seek(top) {
        node.scrollTop = top;
      },
    },
    stops,
    marks: { pair: () => undefined },
    reading,
    announcing: announce,
    screen: {
      draw() {
        spot.current = node.scrollTop >= startOf(1) ? 1 : 0;
        spot.reached = Math.max(spot.reached, spot.current);
        announce.tellChange();
      },
      followEnd() {
        told.followed = (told.followed ?? 0) + 1;
      },
      forget: () => undefined,
    },
    cancelSwap: () => undefined,
    settling: { settle: () => undefined },
    clearSelection: () => undefined,
    report: { turned: () => undefined, passed: () => undefined },
  });

  return { blocks, move, spot, told, node, reading, startOf };
};

test('J goes on from the change that the reader was at before a load', () => {
  const { move, spot, told } = loadAgain({ picked: 0, change: 1 });

  move.pickAgain();
  expect(told).toEqual({ file: 0, lines: [] });

  move.step(1);
  expect(spot.chosen).toMatchObject({ index: 0, change: 2 });
  expect(told.lines).toEqual([16]);
});

test.for([
  ['the file changed', undefined],
  ['its preview was still loading', 'first'],
] as const)('J goes on from the highlighted change when %s', ([, change]) => {
  const { move, reading, spot, told } = loadAgain({ picked: 0, change });

  move.pickAgain();
  expect(told.file).toBe(0);
  expect(reading.now()?.line).toBe(11);

  move.step(1);
  expect(spot.chosen).toMatchObject({ index: 0, change: 2 });
});

const nowhere = { picked: undefined, change: undefined };

/** Scrolls until a row of the first file is at the top, with nothing chosen. */
const scrollTo = (row: number, options: Parameters<typeof loadAgain>[1] = {}) => {
  const review = loadAgain(nowhere, options);

  review.node.scrollTop = review.startOf(0) + row * rowHeight;

  return review;
};

test.for([
  ['J', 1, 2],
  ['K', -1, 0],
] as const)('after a scroll, %s goes on from the highlighted change', ([, way, change]) => {
  const { move, reading, spot } = scrollTo(0, { viewed: [6] });

  expect(reading.now()?.line).toBe(11);

  move.step(way);
  expect(spot.chosen).toMatchObject({ index: 0, change });
});

test('J goes to a change below the screen before it goes past it', () => {
  const { move, node, reading, spot } = scrollTo(0);

  node.clientHeight = 3 * rowHeight;
  expect(reading.now()?.line).toBe(6);

  move.step(1);
  expect(spot.chosen).toMatchObject({ index: 0, change: 0 });
});

test.for([
  ['J', 1, 1],
  ['K', -1, 0],
] as const)('%s leaves a change that starts above the screen', ([, way, change]) => {
  const { move, node, reading, spot } = scrollTo(8);

  node.clientHeight = rowHeight;
  expect(reading.now()?.line).toBe(6);

  move.step(way);
  expect(spot.chosen).toMatchObject({ index: 0, change });
});

test('J right after a scroll goes on from the change highlighted in the file there', () => {
  const { move, node, spot, startOf } = loadAgain(nowhere);

  node.scrollTop = startOf(1);
  move.step(1);

  expect(spot.chosen).toMatchObject({ index: 1, change: 1 });
});

test.for([
  ['J', 1, 1],
  ['K', -1, 0],
] as const)('%s goes on from the screen when a file far above is picked', ([, way, change]) => {
  const { move, node, reading, spot, startOf } = loadAgain(nowhere);

  node.scrollTop = startOf(1) + 8 * rowHeight;
  move.pick(0);
  expect(reading.now()?.block.index).toBe(0);

  move.step(way);
  expect(spot.chosen).toMatchObject({ index: 1, change });
});

test('J does not go past the highlighted preview while it loads', () => {
  const { move, reading, spot } = scrollTo(0, { loading: [0] });

  expect(reading.now()?.block.index).toBe(0);

  move.step(1);
  expect(spot.chosen).toMatchObject({ index: 0, change: 'first' });

  move.step(1);
  expect(spot.chosen).toMatchObject({ index: 0, change: 'first' });
});

test('J to a preview that still loads remembers where the preview was on screen', () => {
  const { move, node, spot, startOf } = scrollTo(8, { loading: [1] });

  move.toChange(0, 2, false);

  const depth = startOf(1) - node.scrollTop;

  move.step(1);
  expect(spot.chosen).toMatchObject({ index: 1, change: 'first', depth });
});

test('J to a preview that still loads does not scroll while its start is in view', () => {
  const { blocks, move, node } = scrollTo(20, { loading: [1] });

  const placeholder = blocks.find(({ index, page }) => index === 1 && page >= 0);

  node.clientHeight = 40 * rowHeight;
  move.toChange(0, 2, false);
  expect(placeholder?.height).toBeGreaterThan(node.clientHeight);

  const before = node.scrollTop;

  move.step(1);
  expect(node.scrollTop).toBe(before);
});

test('centering a preview waits until it has loaded', () => {
  const { blocks, move, node, reading, spot, startOf } = scrollTo(0, { loading: [1] });
  const placeholder = blocks.find(({ index, page }) => index === 1 && page >= 0);

  node.scrollTop = startOf(1) + 7 * rowHeight;
  move.center();
  expect(node.scrollTop).toBe(startOf(1) + 7 * rowHeight);
  expect(spot.chosen).toMatchObject({ index: 1, change: 'first', depth: 'center' });

  const { height = 0, top = 0 } = placeholder ?? {};

  Object.assign(placeholder ?? {}, { loading: false });
  node.clientHeight = height + rowHeight;
  expect(reading.topFor(1)).toBe(top - rowHeight / 2);
});

test('centering a later change of a preview does not scroll while that loads', () => {
  const { move, node, spot } = loadAgain({ picked: 1, change: 1 }, { loading: [1] });
  const before = node.scrollTop;

  move.pickAgain();
  move.center();

  expect(node.scrollTop).toBe(before);
  expect(spot.chosen).toMatchObject({ index: 1, change: 1, depth: 'center' });
});

test('J waits for the other changes of a preview that still loads after a load', () => {
  const { move, spot } = loadAgain({ picked: 0, change: 0 }, { loading: [0] });

  move.pickAgain();
  move.step(1);

  expect(spot.chosen).toMatchObject({ index: 0, change: 0 });
});

test.for([
  ['J', 1],
  ['K', -1],
] as const)('%s waits at a later change of a preview that still loads after a load', ([, way]) => {
  const { move, spot } = loadAgain({ picked: 1, change: 1 }, { loading: [1] });

  move.pickAgain();
  move.step(way);

  expect(spot.chosen).toMatchObject({ index: 1, change: 1 });
});

test('K goes back from the first change of a preview that still loads after a load', () => {
  const { move, spot } = loadAgain({ picked: 1, change: 0 }, { loading: [1] });

  move.pickAgain();
  move.step(-1);

  expect(spot.chosen).toMatchObject({ index: 0, change: 2 });
});

test('a load takes back neither where the reader went since nor a file that is left out', () => {
  const { move, spot } = loadAgain({ picked: 0, change: 1 });

  move.visit(1);
  move.pickAgain();
  expect(spot.chosen).toMatchObject({ index: 1 });

  const shorter = loadAgain({ picked: 1, change: 0 }, { listed: [0] });

  shorter.move.pickAgain();
  expect(shorter.spot.chosen).toBeUndefined();
});

test('half a page keeps the current change until it leaves the screen', () => {
  const { move, node, spot, startOf } = scrollTo(3);

  node.clientHeight = 10 * rowHeight;
  move.toChange(0, 1, false);

  move.half(1);
  expect(node.scrollTop).toBe(startOf(0) + 8 * rowHeight);
  expect(spot.chosen).toMatchObject({ index: 0, change: 1 });
});

test('half a page past the current change goes on from the first one on screen', () => {
  const { move, node, reading, spot, startOf } = scrollTo(3);

  node.clientHeight = 14 * rowHeight;
  move.toChange(0, 0, false);

  move.half(1);
  expect(node.scrollTop).toBe(startOf(0) + 10 * rowHeight);
  expect(spot.chosen).toBeUndefined();
  expect(reading.now()?.line).toBe(11);
});

test('half a page and the ends stay within the review', () => {
  const { move, node, told } = scrollTo(1);

  move.half(-1);
  expect(node.scrollTop).toBe(0);

  move.toEnd(1);
  expect(told.followed).toBe(1);

  const end = node.scrollTop;

  expect(end).toBeGreaterThan(400);
  move.half(1);
  expect(node.scrollTop).toBe(end);
  move.toEnd(-1);
  expect(node.scrollTop).toBe(0);
  expect(told.followed).toBe(1);
});

test('a search that ends leaves the reader at the line of its match, also without a change', () => {
  const { move, spot } = loadAgain({ picked: undefined, change: undefined });
  const line = { file: 0, line: 3, count: 1 };

  move.toMatch(0);
  move.leaveMatch({ ...line, kind: 'unchanged' });
  expect(spot.chosen).toMatchObject({ index: 0, aim: { side: 'right', line: 3 } });
  expect(spot.chosen?.match).toBeUndefined();

  move.toMatch(0);
  move.leaveMatch({ ...line, kind: 'removed' });
  expect(spot.chosen?.aim).toEqual({ side: 'left', line: 3 });
});

test('near the end, marks a change of the file scrolled to, below the end of the one above', () => {
  const { node, move, reading, spot, startOf } = loadAgain(nowhere);

  node.scrollTop = startOf(1) - 200;
  spot.reached = 1;

  expect(reading.now()?.block.index).toBe(1);

  move.step(1);

  expect(spot.chosen).toMatchObject({ index: 1, change: 1 });
});

test('half a page to the end lets go of the change on screen, so that the last file is current', () => {
  const { node, move, spot, startOf } = loadAgain(nowhere);

  spot.chosen = { index: 1, change: 0, settling: false, scroll: 0, viewport: 0 };
  node.scrollTop = startOf(1);
  move.half(1);

  expect(spot.chosen).toBeUndefined();
});
