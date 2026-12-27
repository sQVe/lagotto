import { setTimeout as delay } from 'node:timers/promises';

import { expect, test } from 'vitest';

import { laidOut } from '../layout/laidOut.ts';
import { blockKey, layout } from '../layout/reviewLayout.ts';
import { readingSpot } from '../scroll/readingSpot.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { scroller } from '../scroll/scroller.ts';
import { listing } from './listing.ts';
import { resizing } from './resizing.ts';

const unfiltered = { leftFor: [], before: undefined };

/** A pane that, like in a browser, is as high as its track and never scrolled past its end. */
const openPane = () => {
  const track = { style: { height: '0px' } };
  let scrollTop = 0;

  const node = {
    clientHeight: 400,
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

/** Opens a review of files with so many new lines each, and with a page for each file. */
const openReview = (rows: readonly number[], wrapped: ReadonlyMap<number, number> = new Map()) => {
  const pane = openPane();
  const heights = new Map(wrapped);
  const order = { listed: Array.from(rows.keys()) as readonly number[] };
  let isWidened = false;
  let isCurrentWhole = true;
  let measured: readonly [page: number, height: number] | undefined;

  const files = rows.map((additions, first) => ({
    path: `${first}.txt`,
    label: 'Modified',
    kind: 'change',
    additions,
    deletions: 0,
    first,
    pages: [additions],
  }));

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const laid = laidOut(() => layout(files, new Set(), heights, documents, order.listed));

  const scrolling = scroller({
    ...pane,
    laid,
    moved() {
      if (spot.chosen) {
        spot.chosen.scroll = scrolling.physicalScrollTop();
      }
    },
  });

  const spot: ReadingSpot = readingSpot({
    ...pane,
    laid,
    mounted: new Map(),
    scroller: scrolling,
    rowHeight: () => 19,
    topFor: laid.startOf,
  });

  const sizes = resizing({
    ...pane,
    signal: new AbortController().signal,
    laid,
    scroller: scrolling,
    spot,
    isCurrentWhole: () => isCurrentWhole,
    width: { isSame: () => !isWidened, renew: () => isWidened },
    heights: {
      forget() {
        heights.clear();
      },
      isDrawn: () => true,
      read() {
        if (measured) {
          heights.set(...measured);
        }

        return measured !== undefined;
      },
    },
    screen: {
      draw: () => undefined,
      drawnTop: () => -1,
      expectSize: () => undefined,
      expectsSize: () => false,
    },
    settling: { settle: () => undefined },
    hidden: () => ({ followFocus: () => undefined, isFollowing: () => false }),
  });

  scrolling.resize();

  return {
    ...pane,
    order,
    laid,
    scrolling,
    spot,
    /** Notes what is at the top once the screen is drawn. */
    async note() {
      sizes.noteLine();
      await delay(0);
    },
    /** Makes the window so wide that no line wraps. */
    widen() {
      isWidened = true;
      sizes.followWidth();
      sizes.close();
    },
    /** Makes the window narrower, so that the current change is not all on screen any longer. */
    narrow() {
      isCurrentWhole = false;
      isWidened = true;
      sizes.followWidth();
      sizes.close();
    },
    /** Draws a page, which is then higher or lower than it was guessed to be. */
    measure(page: number, height: number) {
      measured = [page, height];
      sizes.follow([]);
      sizes.close();
    },
  };
};

/**
 * Picks a line in the last of some files, of which the first has long lines. Then makes the window so
 * wide that none wraps.
 */
const widen = (rows: readonly number[], wrappedHeight: number, scrollTop: number) => {
  const { node, scrolling, spot, ...review } = openReview(rows, new Map([[0, wrappedHeight]]));
  const index = rows.length - 1;

  node.scrollTop = scrollTop;

  const before = scrolling.scrollPosition();
  const place = { page: index, side: 'right', line: 40 } as const;

  spot.chosen = { index, settling: false, scroll: node.scrollTop, viewport: 400 };
  spot.holdLine({ place, offset: 0, top: 0, index, scroll: before });
  review.widen();
  spot.checkChosen();

  return { spot, before, after: scrolling.scrollPosition() };
};

/** Lists fewer files, draws the first one lower than it was guessed to be, and lists all again. */
const filterAndBack = (
  review: ReturnType<typeof openReview>,
  listed: readonly number[],
  meanwhile: () => void = () => undefined,
) => {
  const { order, laid, scrolling, spot } = review;
  const all = order.listed;

  // SAFETY: Only this property of the root is used.
  const root = { inert: false } as HTMLElement;

  const list = listing({
    ...review,
    root,
    hasFiles: true,
    scroller: scrolling,
    topFor: laid.startOf,
    open: () => undefined,
    showFiles() {
      laid.renew();
      scrolling.resize(true);
    },
    draw: () => undefined,
  });

  list.arrange(listed, unfiltered);
  meanwhile();
  review.measure(0, 900);
  spot.checkChosen();
  list.arrange(all, unfiltered);
};

test('holds the line at the top when the review now ends above its place', () => {
  const { spot, after } = widen([50], 3000, 2500);

  expect(spot.checkHeld()).toBeDefined();
  expect(after).toBe(550);
});

test('holds the line at the top when the scroll bar stands for less of a very long review', () => {
  const { spot, before, after } = widen([3_000_000], 90_000_000, 10_000_000);

  expect(spot.checkHeld()).toBeDefined();
  expect(after).toBe(before);
});

test('keeps the picked line when only files above it get shorter at the end of the review', () => {
  const endOfReview = Number.POSITIVE_INFINITY;
  const { spot } = widen([50, 100], 5000, endOfReview);

  expect(spot.checkHeld()?.index).toBe(1);
  expect(spot.chosen?.index).toBe(1);
});

test('goes to the current change when a new width moves it off the screen after a mark', () => {
  const { spot, scrolling, narrow } = openReview([60, 60]);

  spot.chosen = {
    index: 0,
    change: 1,
    marked: { change: 0 },
    settling: false,
    scroll: 0,
    viewport: 400,
  };

  scrolling.seek(0);
  narrow();

  expect(spot.chosen).toMatchObject({ change: 1, settling: true });
  expect(spot.chosen.marked).toBeUndefined();
});

test('stays where the reader works in the file when a new width follows a mark', () => {
  const { spot, scrolling, narrow } = openReview([60, 60]);

  spot.chosen = {
    index: 0,
    change: 1,
    marked: { change: 0 },
    settling: false,
    scroll: 0,
    viewport: 400,
  };

  scrolling.seek(100);
  spot.stopSettling();
  narrow();

  expect(spot.chosen.settling).toBe(false);
  expect(scrolling.scrollPosition()).toBe(100);
});

test('goes back to a file that was left out, also when the review got shorter meanwhile', () => {
  const review = openReview([60, 10, 60]);
  const { laid, scrolling } = review;

  scrolling.seek(laid.startOf(2));
  filterAndBack(review, [0, 1]);

  expect(scrolling.scrollPosition()).toBe(laid.startOf(2));
});

test('stays where the reader went while a file was left out', () => {
  const review = openReview([60, 10, 60]);
  const { node, laid, scrolling } = review;

  scrolling.seek(laid.startOf(2));

  filterAndBack(review, [0, 1], () => {
    node.scrollTop = 100;
  });

  expect(scrolling.scrollPosition()).toBe(100);
});

test('brings a file back to the top that could not stay there while others were left out', () => {
  const review = openReview([60, 3, 10, 60]);
  const { node, laid, scrolling, spot } = review;

  scrolling.seek(laid.startOf(2));
  spot.chosen = { index: 2, settling: true, scroll: node.scrollTop, viewport: 400 };
  filterAndBack(review, [0, 2]);

  expect(scrolling.scrollPosition()).toBe(laid.startOf(2));
});

test('stays at the file at the top when one further down, which a switch put back, is left out', async () => {
  const review = openReview([60, 10, 60]);
  const { laid, scrolling, spot } = review;
  const block = laid.plan.blocks.findLast(({ index }) => index === 1);

  spot.current = 0;
  const key = block ? blockKey(block) : -1;
  spot.pin(key, 300, { startsBelow: true });

  const before = scrolling.scrollPosition();

  await review.note();
  spot.checkChosen();
  filterAndBack(review, [0, 2]);

  expect(before).toBeGreaterThan(0);
  expect(scrolling.scrollPosition()).toBe(before);
});
