import { expect, test } from 'vitest';

import { nothingKept } from '../kept/kept.ts';
import type { KeptPlace, KeptReview } from '../kept/kept.ts';
import { moveKeptAndLost } from '../kept/moveKeptAndLost.ts';
import { returnToPlace } from '../kept/returnToPlace.ts';
import { laidOut } from '../layout/laidOut.ts';
import { layout } from '../layout/reviewLayout.ts';
import { readingSpot } from '../scroll/readingSpot.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { scroller } from '../scroll/scroller.ts';
import { listing } from './listing.ts';

const rowHeight = 19;
const shownRows = 20;

/** The lines of a new file. */
const linesOf = (name: string, count: number) =>
  Array.from({ length: count }, (_, line) => `${name} ${line + 1}`);

/** A pane that, like in a browser, is as high as its track and never scrolled past its end. */
const openPane = () => {
  const track = { style: { height: '0px' } };
  let scrollTop = 0;

  const node = {
    clientHeight: shownRows * rowHeight,
    get scrollHeight() {
      return Number.parseFloat(track.style.height);
    },
    get scrollTop() {
      scrollTop = Math.min(scrollTop, node.scrollHeight - node.clientHeight);

      return scrollTop;
    },
    set scrollTop(top) {
      scrollTop = top;
    },
  };

  // SAFETY: Only the height and the place of the scroll bar are used.
  return { node: node as HTMLElement, track: track as HTMLElement };
};

/** A review of new files with these lines, which are all on one page. */
const openReview = (
  contents: readonly (readonly string[])[],
  {
    listed = Array.from(contents.keys()),
    older = nothingKept,
    leftFor = [],
  }: {
    readonly listed?: readonly number[];
    readonly leftFor?: readonly number[];
    readonly older?: KeptReview;
  } = {},
) => {
  const pane = openPane();
  const { node } = pane;
  const { signal } = new AbortController();
  const order = { listed };
  const collapsed = new Set<number>();

  const files = contents.map(({ length }, first) => ({
    path: `${first}.txt`,
    label: 'Added',
    kind: 'new',
    additions: length,
    deletions: 0,
    first,
    pages: [length],
  }));

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const laid = laidOut(() => layout(files, collapsed, new Map(), documents, order.listed));

  const scrolling = scroller({
    ...pane,
    laid,
    moved() {
      if (spot.chosen) {
        spot.chosen.scroll = scrolling.physicalScrollTop();
      }

      if (spot.lost?.scroll === scrolling.movedFrom()) {
        spot.lost.scroll = scrolling.physicalScrollTop();
      }
    },
  });

  const spot: ReadingSpot = readingSpot({
    ...pane,
    laid,
    mounted: new Map(),
    scroller: scrolling,
    rowHeight: () => rowHeight,
    topFor: laid.startOf,
  });

  const parts = { ...scrolling, node, laid, spot, draw: spot.checkChosen };

  const list = listing({
    ...parts,
    // SAFETY: Only `inert` is set on the root.
    root: {} as HTMLElement,
    hasFiles: true,
    order,
    scroller: scrolling,
    topFor: laid.startOf,
    open: () => undefined,
    showFiles() {
      laid.renew();
      scrolling.resize(true);
    },
  });

  const returning = returnToPlace({
    ...parts,
    older,
    initial: { leftFor },
    signal,
    files,
    collapsed,
    documents,
    gaps: { awaitsEnd: () => false, openedAt: () => undefined },
    cache: {
      load: async (page) => {
        const lines = contents[page] ?? [];

        return `@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}\n`).join('')}`;
      },
    },
    expansions: new Map(),
    mounted: new Map(),
    blocks: () => laid.plan.blocks,
    starts: () => laid.plan.starts,
    layout: () => 'split',
    isOnScreen: () => true,
    isDrawn: () => true,
    settleLine: () => undefined,
    showLearned: () => undefined,
    pin: () => false,
  });

  const pick = (index: number) => {
    const { scrollTop: scroll, clientHeight: viewport } = node;

    spot.chosen = { index, settling: false, scroll, viewport };
  };

  /** The file at the top, and its first line on screen. */
  const atTop = () => {
    const { blocks } = laid.plan;
    const top = scrolling.scrollPosition();
    const block = blocks.findLast((other) => other.rows !== undefined && other.top <= top);

    return { index: block?.index ?? -1, line: Math.round((top - (block?.top ?? 0)) / rowHeight) };
  };

  const placeNow = (): KeptPlace | undefined => {
    const { index, line } = atTop();
    const lines = contents[index]?.slice(line, line + shownRows) ?? [];

    return {
      index,
      isInside: true,
      past: scrolling.scrollPosition() - laid.startOf(index),
      page: 0,
      lines: lines.map((text, row) => ({
        side: 'right',
        number: line + row + 1,
        text,
        isChanged: true,
        offset: 0,
        top: row * rowHeight,
        start: row * rowHeight,
      })),
      rows: [],
      below: [],
    };
  };

  scrolling.resize();

  return {
    node,
    spot,
    pick,
    leftOut: list.leftOut,
    scrollTo(index: number, line: number): void {
      node.scrollTop = laid.startOf(index) + line * rowHeight;
    },
    /** Shows these files, and says what is at the top once that stands still. */
    filter: async (next: readonly number[], left: readonly number[] = []) => {
      const before = placeNow();

      list.arrange(next, { leftFor: left, before });
      list.forgetLeft(left);
      returning.goBack(before, pick);
      await returning.ready();

      const { index, line } = atTop();

      return contents[index]?.[line];
    },
    /** Loads a newer version, where a filter lists these files and each file has another number. */
    load: async (
      newer: readonly (readonly string[])[],
      {
        shown,
        now,
        left = [],
      }: {
        readonly shown: readonly number[];
        readonly now: readonly (number | undefined)[];
        readonly left?: readonly number[];
      },
    ) => {
      const { chosen } = spot;

      const keeping = {
        ...nothingKept,
        place: placeNow(),
        picked: chosen?.index === atTop().index ? undefined : chosen?.index,
        lost: list.leftOut(),
        alone: list.leftAlone(),
      };

      const nextNow = (others: readonly number[], index: number) =>
        now[others.slice(others.indexOf(index)).find((other) => now[other] !== undefined) ?? -1];

      const versions = [contents, newer].map((all) => all.map(() => ({})));
      const [before = [], after = []] = versions;

      const kept = moveKeptAndLost(keeping, before, after, {
        now: (index) => now[index],
        near: (index) => nextNow(order.listed, index),
        nearIn: nextNow,
      });

      const review = openReview(newer, { listed: shown, older: kept, leftFor: left });

      review.start();
      await review.ready();

      return review;
    },
    start(): void {
      returning.start(() => {
        if (older.picked !== undefined) {
          pick(older.picked);
        }
      });
    },
    ready: returning.ready,
  };
};

const [notes, code, readme] = [linesOf('Note', 10), linesOf('Code', 100), linesOf('Read', 3)];
const files = [notes, code, readme];

test.for([
  ['only it', [0, 1]],
  ['the file at the top too', [0]],
] as const)(
  'a file near the end that was picked is the current one again after a filter without %s',
  async ([, shown]) => {
    const { node, spot, pick, filter } = openReview(files);

    node.scrollTop = Infinity;
    const { scrollTop } = node;

    pick(2);
    await filter(shown);
    expect(spot.chosen).toBeUndefined();

    await filter([0, 1, 2]);
    expect(node.scrollTop).toBe(scrollTop);
    expect(spot.chosen).toMatchObject({ index: 2, settling: false });
  },
);

test('a picked file does not come back once the reader scrolled during the filter', async () => {
  const { node, spot, pick, filter } = openReview(files);

  node.scrollTop = Infinity;
  pick(2);
  await filter([0, 1]);
  node.scrollTop -= 200;
  const { scrollTop } = node;

  await filter([0, 1, 2]);
  expect(node.scrollTop).toBe(scrollTop);
  expect(spot.chosen).toBeUndefined();
});

test('the reader is back at the same line after a load during a filter', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);

  const newer = await review.load([notes, ['New', ...notes], ['Added', ...code], readme], {
    shown: [0],
    now: [0, 2, 3],
  });

  expect(newer.spot.lost).toMatchObject({ place: { kept: { index: 2 }, order: [0, 2, 3] } });
  expect(await newer.filter([0, 1, 2, 3])).toBe('Code 41');
  expect(newer.spot.lost).toBeUndefined();
});

const other = linesOf('Other', 100);

test('a file that is alone comes back at its line, also after a scroll in the one between', async () => {
  const review = openReview([notes, code, other, readme], { listed: [1] });

  review.scrollTo(1, 40);
  expect(await review.filter([2], [1])).toBe('Other 1');
  review.scrollTo(2, 30);
  expect(await review.filter([3], [1, 2])).toBe('Read 1');
  expect(await review.filter([], [1, 2])).toBeUndefined();
  expect(await review.filter([2], [1])).toBe('Other 31');
  expect(await review.filter([1])).toBe('Code 41');
});

test('a file that the reader left for another one does not come back at its line', async () => {
  const review = openReview([notes, code, other], { listed: [1] });

  review.scrollTo(1, 40);
  await review.filter([2], [1]);
  review.scrollTo(2, 30);
  await review.filter([0]);
  expect(await review.filter([1])).toBe('Code 1');
});

test('a load during a filter keeps the line of a file that is alone, also after a scroll', async () => {
  const review = openReview([code, other], { listed: [0] });

  review.scrollTo(0, 40);
  await review.filter([1], [0]);
  review.scrollTo(1, 30);

  const newer = await review.load([['New', ...code], other], {
    shown: [1],
    now: [0, 1],
    left: [0],
  });

  newer.scrollTo(1, 50);
  expect(await newer.filter([0])).toBe('Code 41');
});

test('a load during two filters keeps the line of each file that is alone', async () => {
  const review = openReview([code, other, readme], { listed: [0] });

  review.scrollTo(0, 40);
  await review.filter([1], [0]);
  review.scrollTo(1, 30);
  await review.filter([2], [0, 1]);

  const newer = await review.load([['New', ...code], other, readme], {
    shown: [2],
    now: [0, 1, 2],
    left: [0, 1],
  });

  expect(await newer.filter([1], [0])).toBe('Other 31');
  expect(await newer.filter([0])).toBe('Code 41');
});

test('a second filter right after a load keeps the line of the file on screen', async () => {
  const review = openReview([code, other, readme], { listed: [0] });

  review.scrollTo(0, 40);
  await review.filter([1], [0]);
  review.scrollTo(1, 30);

  const newer = await review.load([code, other, readme], {
    shown: [1],
    now: [0, 1, 2],
    left: [0],
  });

  await newer.filter([2], [0, 1]);
  expect(await newer.filter([1], [0])).toBe('Other 31');
  expect(await newer.filter([0])).toBe('Code 41');
});

test('two loads during a filter keep the line and the picked file', async () => {
  const review = openReview(files);

  review.node.scrollTop = Infinity;
  review.pick(2);
  await review.filter([0]);

  const same = { shown: [0], now: [0, 1, 2] };
  const newer = await (await review.load(files, same)).load(files, same);

  await newer.filter([0, 1, 2]);
  expect(newer.node.scrollTop).toBe(newer.node.scrollHeight - newer.node.clientHeight);
  expect(newer.spot.chosen).toMatchObject({ index: 2 });
});

test('the reader starts at the next file when a load took the one that the filter left out', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);

  const newer = await review.load([notes, [...readme, ...code]], {
    shown: [0],
    now: [0, undefined, 1],
  });

  expect(await newer.filter([0, 1])).toBe('Read 1');
});

test('a file picked during a filter stays on screen after a load', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);
  const newer = await review.load(files, { shown: [0], now: [0, 1, 2] });

  newer.pick(0);

  expect(await newer.filter([0, 1, 2])).toBe('Note 1');
  expect(newer.spot).toMatchObject({ chosen: { index: 0 }, lost: undefined });
});

test('a file picked during a filter stays on screen when a load comes right after', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);
  review.pick(0);
  const newer = await review.load(files, { shown: [0], now: [0, 1, 2] });

  expect(await newer.filter([0, 1, 2])).toBe('Note 1');
});

test('the reader starts at the top of the file when a load replaced all its lines', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);

  const newer = await review.load([notes, linesOf('Other', 100), readme], {
    shown: [0],
    now: [0, 1, 2],
  });

  expect(await newer.filter([0, 1, 2])).toBe('Other 1');
});

test('the reader who scrolls on the way back is left alone', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);

  const newer = await review.load([notes, ['Added', ...code], readme], {
    shown: [0],
    now: [0, 1, 2],
  });

  const back = newer.filter([0, 1, 2]);

  newer.scrollTo(1, 70);

  expect(await back).toBe('Code 70');
});

test('the reader who scrolls on the way back is left alone when the lines there are gone', async () => {
  const lines = [
    { side: 'right', number: 41, text: 'Gone', isChanged: true, offset: 0, top: 0, start: 0 },
  ] as const;

  const below = [{ index: 2, top: 100 }];
  const place = { index: 1, isInside: true, past: 0, page: 0, lines, rows: [], below };
  const lost = { place, picked: undefined, order: [0, 1, 2] };
  const review = openReview(files, { listed: [0], older: { ...nothingKept, lost } });

  review.start();
  await review.ready();

  const back = review.filter([0, 1, 2]);

  review.scrollTo(1, 70);

  expect(await back).toBe('Code 71');
});

test('a filter that ends before a load is back at its place wins', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);

  const lost = review.leftOut();
  const place = { index: 0, isInside: true, past: 0, page: 0, lines: [], rows: [], below: [] };
  const newer = openReview(files, { listed: [0], older: { ...nothingKept, place, lost } });

  newer.start();

  expect(await newer.filter([0, 1, 2])).toBe('Code 41');
  expect(newer.spot.lost).toBeUndefined();
});

test('a newer version that lists every file does not go back to what the filter left out', async () => {
  const review = openReview(files);

  review.scrollTo(1, 40);
  await review.filter([0]);

  const newer = await review.load(files, { shown: [0, 1, 2], now: [0, 1, 2] });

  expect(newer.spot.lost).toBeUndefined();
  await newer.filter([0]);
  expect(await newer.filter([0, 1, 2])).toBe('Note 1');
});

test('a load keeps the distance into a file whose place has no text, such as a picture', async () => {
  const { node, scrollTo } = openReview(files);

  scrollTo(1, 40);

  const past = 40 * rowHeight;
  const place = { index: 1, isInside: true, past, page: 0, lines: [], rows: [], below: [] };
  const newer = openReview(files, { older: { ...nothingKept, place } });

  newer.start();
  await newer.ready();
  expect(newer.node.scrollTop).toBe(node.scrollTop);
});
