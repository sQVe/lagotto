import { expect, test } from 'vitest';

import { rowHeights } from '../../../kit/style/rowHeights.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import { stopList } from '../layout/stopList.ts';
import type { Stop } from '../layout/stops.ts';
import { currentStop } from './currentStop.ts';
import type { Chosen } from './currentStop.ts';

type Change = readonly [first: number, last: number];

const rowHeight = rowHeights.line;

const entry = (path: string, first: number, changes: readonly Change[]): FileEntry => ({
  path,
  first,
  pages: changes.length > 0 ? [100] : [],
  stops: changes.map(([row]) => [row, row + 1]),
  label: 'Modified',
  kind: 'change',
  additions: changes.length,
  deletions: 0,
});

const nameOf = (stop: Stop) => `${stop.block.index}:${stop.row}`;

/** Files of 100 rows on a screen of 20 rows, with a change for each pair of rows. */
const review = (...first: readonly (readonly Change[])[]) => {
  let changes = first;
  const files = changes.map((own, index) => entry(`${index}.ts`, index, own));

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const { starts, ...plan } = layout(files, new Set(), new Map(), documents);
  let { blocks } = plan;
  const startOf = (index: number) => starts.get(index) ?? 0;
  const node = { scrollTop: 0, clientHeight: 20 * rowHeight };
  const viewed = new Set<string>();
  const viewedParts = new Map();

  const stops = stopList({
    blocks: () => blocks,
    startOf,
    layout: () => 'split',
    parts: () => viewedParts,
    rowsOn: () => undefined,
  });

  let chosen: Chosen | undefined;
  let isDrawing = false;
  /** Where rows are that have only old lines, when those are higher than the new ones around them. */
  let raised: ReadonlyMap<number, number> = new Map();
  const drawnAt = (row: number) => raised.get(row) ?? row;
  let isLoaded = true;

  const spot = {
    isInLastScreen: false,
    isAtNewFile: false,
    /** The file that the reader got to, when it is not the one at the top. */
    reached: undefined as number | undefined,
  };

  const reading = currentStop({
    stops,
    mounted: new Map(),
    blocks: () => blocks,
    startOf,
    layout: () => 'split',
    chosen: () => chosen,
    active: () =>
      chosen?.index ??
      spot.reached ??
      files.findLastIndex((_, index) => startOf(index) <= node.scrollTop),
    searching: () => undefined,
    rangeIn: () => undefined,
    depthOf: ({ row }) => drawnAt(row) * rowHeight,
    bottomOf: ({ row }) => (drawnAt(row) + 1) * rowHeight,
    noteEndOf: ({ row }) => (drawnAt(row) + 1) * rowHeight,
    isLevel: () => raised.size === 0,
    rowHeight: () => rowHeight,
    scrollPosition: () => node.scrollTop,
    viewHeight: () => node.clientHeight,
    isStopViewed: (stop) => viewed.has(nameOf(stop)),
    endOf(stop) {
      if (!isLoaded) {
        return undefined;
      }

      const change = changes[stop.block.index]?.[stops.numberOf(stop)];

      return change && { block: stop.block, row: change[1] };
    },
    isDrawn: () => true,
    isDrawing: () => isDrawing,
    spot,
  });

  /** The current change, as the number of its file and its first row. */
  const now = () => {
    const stop = reading.now();

    return stop && nameOf(stop);
  };

  return {
    now,
    forget: reading.forget,
    spot,
    viewed,
    /** Puts a row of a file at the top of the screen, and says which change is the current one. */
    scrollTo(file: number, row: number) {
      const code = blocks.find(({ index, page }) => index === file && page >= 0);

      chosen = undefined;
      node.scrollTop = (code?.top ?? 0) + row * rowHeight;

      return now();
    },
    toStart(file: number) {
      chosen = undefined;
      node.scrollTop = startOf(file);

      return now();
    },
    /** Goes to a file, or to a change in it, without a scroll. */
    choose(index: number, change?: number, { settling = false, line = 0 } = {}) {
      chosen = {
        index,
        settling,
        scroll: node.scrollTop,
        viewport: node.clientHeight,
        ...(change !== undefined && { change }),
        ...(line > 0 && { aim: { side: 'right' as const, line } }),
      };

      return now();
    },
    /** Lays the first file out with other changes. */
    layOut(own: readonly Change[]) {
      changes = [own, ...changes.slice(1)];

      const others = files.map((file, index) => (index === 0 ? entry('0.ts', 0, own) : file));

      ({ blocks } = layout(others, new Set(), new Map(), documents));

      return now();
    },
    raise(rows: ReadonlyMap<number, number>) {
      raised = rows;
    },
    load(loaded: boolean) {
      isLoaded = loaded;
    },
    during<Result>(action: () => Result) {
      isDrawing = true;

      const result = action();

      isDrawing = false;

      return result;
    },
  };
};

test('a change stays the current one while half of it is on screen, and then the next one is', () => {
  const { choose, scrollTo } = review([
    [10, 19],
    [22, 23],
  ]);

  scrollTo(0, 7);
  expect(choose(0, 0)).toBe('0:10');

  expect(scrollTo(0, 11)).toBe('0:10');
  expect(scrollTo(0, 15)).toBe('0:10');
  expect(scrollTo(0, 16)).toBe('0:22');
  expect(scrollTo(0, 11)).toBe('0:22');
});

test('a change longer than the screen stays the current one while it fills half of the screen', () => {
  const { choose, scrollTo } = review([
    [10, 69],
    [72, 73],
  ]);

  scrollTo(0, 7);
  choose(0, 0);

  expect(scrollTo(0, 30)).toBe('0:10');
  expect(scrollTo(0, 60)).toBe('0:10');
  expect(scrollTo(0, 61)).toBe('0:72');
});

test('a change beside a later one that is higher stays the current one', () => {
  const { raise, scrollTo } = review([
    [10, 39],
    [44, 44],
    [70, 71],
  ]);

  raise(new Map([[44, 14]]));

  expect(scrollTo(0, 20)).toBe('0:10');
  expect(scrollTo(0, 60)).toBe('0:70');
});

test('a scroll goes past the last rows of a change to one that is all on screen', () => {
  const { scrollTo } = review([
    [10, 19],
    [30, 31],
    [60, 61],
  ]);

  expect(scrollTo(0, 50)).toBe('0:60');
  expect(scrollTo(0, 18)).toBe('0:30');
});

test('the current change is in the next file when the file at the top shows none', () => {
  const { scrollTo } = review([[10, 11]], [[2, 3]]);

  expect(scrollTo(0, 95)).toBe('1:2');
});

test('the current change is above the screen when no change is on screen', () => {
  const { scrollTo } = review([[10, 11]], [[50, 51]]);

  expect(scrollTo(0, 40)).toBe('0:10');
});

test('a scroll goes to a change that is not viewed, but does not leave a viewed one for it', () => {
  const { choose, scrollTo, viewed } = review([
    [10, 11],
    [15, 16],
  ]);

  viewed.add('0:10');
  expect(scrollTo(0, 5)).toBe('0:15');

  choose(0, 0);
  expect(scrollTo(0, 6)).toBe('0:10');
});

test('a file that the reader goes to starts at its first change, and a click stays at the change', () => {
  const { choose, now, scrollTo, toStart } = review([
    [2, 3],
    [8, 9],
  ]);

  toStart(0);
  choose(0, 1);
  scrollTo(0, 1);
  expect(choose(0)).toBe('0:8');

  expect(choose(0, undefined, { line: 3 })).toBe('0:2');

  choose(0, 1);
  expect(choose(0, undefined, { settling: true })).toBe('0:2');
  expect(now()).toBe('0:2');
});

test('a file without changes is the current one until something of it is above the screen', () => {
  const { choose, scrollTo, toStart } = review([], [[2, 3]]);

  expect(toStart(0)).toBeUndefined();
  expect(scrollTo(1, 0)).toBe('1:2');
  expect(toStart(0)).toBe('1:2');
  expect(choose(0)).toBeUndefined();
});

test('in the last screen, the current change stays until a scroll gets to another file', () => {
  const { choose, scrollTo, spot } = review([[95, 96]], [[2, 3]]);

  scrollTo(0, 90);
  choose(0, 0);
  spot.isInLastScreen = true;

  expect(scrollTo(0, 92)).toBe('0:95');

  spot.isAtNewFile = true;
  expect(scrollTo(1, 0)).toBe('1:2');
});

test('the current change stays the same when a new layout splits the change above it', () => {
  const { layOut, scrollTo, choose } = review([
    [2, 6],
    [9, 10],
    [12, 13],
  ]);

  scrollTo(0, 0);
  choose(0, 1);
  scrollTo(0, 1);

  expect(
    layOut([
      [2, 3],
      [5, 6],
      [9, 10],
      [12, 13],
    ]),
  ).toBe('0:9');
});

test('in the last screen, a file that gets its turn keeps the change that was current in it', () => {
  const { choose, scrollTo, spot } = review([
    [2, 3],
    [8, 9],
  ]);

  scrollTo(0, 0);
  choose(0, 1);
  spot.isInLastScreen = true;
  spot.isAtNewFile = true;

  expect(scrollTo(0, 1)).toBe('0:8');
});

test('in the last screen, the current change stays while the next file shows too little', () => {
  const { choose, scrollTo, spot } = review(
    [
      [90, 91],
      [96, 97],
    ],
    [[2, 30]],
  );

  scrollTo(0, 85);
  choose(0, 1);
  spot.isInLastScreen = true;
  spot.isAtNewFile = true;
  spot.reached = 1;

  expect(scrollTo(0, 86)).toBe('0:96');
});

test('in the last screen, a change in full view goes before the last rows of another', () => {
  const { choose, scrollTo, spot } = review([[80, 94]], [[2, 3]]);

  scrollTo(0, 78);
  choose(0, 0);
  spot.isInLastScreen = true;

  expect(scrollTo(0, 92)).toBe('1:2');
});

test('in the last screen, a visible change goes before those of the file at the top', () => {
  const { scrollTo, spot } = review([[50, 51]], [[2, 3]]);

  expect(scrollTo(0, 90)).toBe('1:2');

  spot.isInLastScreen = true;
  expect(scrollTo(0, 92)).toBe('1:2');
});

test('the first change that is left becomes the current one once its marks are known', () => {
  const { load, now, scrollTo, viewed } = review([
    [2, 3],
    [8, 9],
  ]);

  load(false);
  expect(scrollTo(0, 0)).toBe('0:2');

  viewed.add('0:2');
  load(true);
  expect(now()).toBe('0:8');
});

test('a place that a list or undo led to has the first change there that is left', () => {
  const { choose, scrollTo, viewed } = review([
    [2, 16],
    [18, 23],
  ]);

  viewed.add('0:2');
  scrollTo(0, 0);
  expect(choose(0, undefined, { line: 19 })).toBe('0:18');
});

test('a reader who goes to an end of the review starts again at the first change there', () => {
  const { choose, forget, scrollTo } = review([
    [2, 3],
    [8, 9],
  ]);

  scrollTo(0, 1);
  choose(0, 1);
  expect(scrollTo(0, 0)).toBe('0:8');

  forget();
  expect(scrollTo(0, 0)).toBe('0:2');
});

test('the current change waits until the screen is drawn, as heights are a guess before', () => {
  const { during, now, scrollTo } = review([
    [10, 11],
    [50, 51],
  ]);

  expect(scrollTo(0, 5)).toBe('0:10');
  expect(during(() => scrollTo(0, 45))).toBe('0:10');
  expect(now()).toBe('0:50');
});
