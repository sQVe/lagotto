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

const file: FileEntry = {
  path: 'a.ts',
  first: 0,
  pages: [40],
  stops: [5, 20, 30].map((row) => [row, row + 1]),
  label: 'Modified',
  kind: 'change',
  additions: 20,
  deletions: 0,
};

/** Goes to a match in a file with changes that start on lines 6, 21 and 31. */
const goToMatch = (line: number, { isLoading = false } = {}) => {
  const rendered = isLoading ? [0] : [];

  const documents = {
    rendered: new Set(rendered),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const plan = layout([file], new Set(), new Map(), documents);
  const { blocks, starts } = plan;
  const startOf = (index: number) => starts.get(index) ?? 0;
  const node = { scrollTop: startOf(0), clientHeight: 400 };
  const place = [0, line - 1] as const;
  const found = { file: 0, kind: 'added', line, places: [place, place], count: 1 } as const;

  /** The lines that a screen reader said. */
  const said: number[] = [];

  const start = {
    chosen: undefined,
    current: 0,
    active: () => 0,
    checkChosen: () => undefined,
    stopSettling: () => undefined,
  };

  // SAFETY: Nobody scrolls here, so moving only sets what is chosen.
  const spot = start as unknown as ReadingSpot;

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
    active: () => spot.chosen?.index ?? spot.current,
    searching: () => ({ query: 'total', lines: [found], row: 0, nth: 0 }),
    rangeIn: () => undefined,
    depthOf: ({ row }) => row * rowHeight,
    isLevel: () => true,
    rowHeight: () => rowHeight,
    scrollPosition: () => node.scrollTop,
    viewHeight: () => node.clientHeight,
    isStopViewed: () => false,
    endOf: () => undefined,
    bottomOf: ({ row }) => (row + 1) * rowHeight,
    noteEndOf: ({ row }) => (row + 1) * rowHeight,
    isDrawn: () => true,
    spot: { isInLastScreen: false, isAtNewFile: false },
    isDrawing: () => false,
  });

  const announce = announcing({
    // SAFETY: Only the data attributes are read.
    root: { dataset: {} } as HTMLElement,
    mounted: new Map(),
    spot,
    reading,
    changes: { show: () => undefined },
    report: {
      active: () => undefined,
      reached(_, reached) {
        said.push(reached);
      },
    },
  });

  const parts = {
    node,
    laid: { plan },
    spot,
    scroller: {
      seek(top: number) {
        node.scrollTop = top;
      },
    },
    stops,
    marks: { pair: () => undefined },
    reading,
    announcing: announce,
    screen: { draw: announce.tellChange, forget: () => undefined },
    cancelSwap: () => undefined,
    settling: { settle: () => undefined },
    clearSelection: () => undefined,
    report: { passed: () => undefined },
  };

  // SAFETY: Going to a match and on from there uses only these parts.
  const move = moving(parts as unknown as Parameters<typeof moving>[0]);

  move.toMatch(0);

  return { move, node, reading, spot, said, draw: announce.tellChange };
};

test('the change with the match stays the current one when the search ends', () => {
  const { move, node, reading, said, draw } = goToMatch(13);
  const top = node.scrollTop;

  // The change starts above the screen.
  expect(top).toBeGreaterThan(5 * rowHeight);
  expect(reading.now()?.line).toBe(6);

  move.leaveMatch();
  draw();

  expect(reading.now()?.line).toBe(6);
  expect(node.scrollTop).toBe(top);
  expect(said).toEqual([]);
});

test('J goes on from the change with the match after the search', () => {
  const { move, reading } = goToMatch(21);

  move.leaveMatch();
  move.step(1);

  expect(reading.now()?.line).toBe(31);
});

test('K goes to the start of the change with the match first after the search', () => {
  const { move, node, reading } = goToMatch(13);
  const top = node.scrollTop;

  move.leaveMatch();
  move.step(-1);

  expect(reading.now()?.line).toBe(6);
  expect(node.scrollTop).toBeLessThan(top);
});

test('no change becomes the current one while the preview with the match still loads', () => {
  const { move, spot } = goToMatch(13, { isLoading: true });

  expect(spot.chosen?.match).toBe('found');
  move.leaveMatch();

  expect(spot.chosen?.match).toBeUndefined();
  expect(spot.chosen?.change).toBeUndefined();
});

test('K does not go to the last change of a preview that still loads', () => {
  const { move, node, spot } = goToMatch(13, { isLoading: true });

  move.toChange(0, 0, false);
  node.scrollTop += rowHeight;
  move.step(-1);

  expect(spot.chosen?.change).toBe(0);
});

test('centering puts the middle of a match without a line of its own in the middle', () => {
  const { move, node, reading } = goToMatch(13, { isLoading: true });
  const { height = 0, top = 0 } = reading.matchPlace()?.block ?? {};

  node.clientHeight = height + 2 * rowHeight;
  node.scrollTop = 0;
  move.center();

  expect(height).toBeGreaterThan(rowHeight);
  expect(node.scrollTop).toBe(top - Math.min(top, rowHeight));
});
