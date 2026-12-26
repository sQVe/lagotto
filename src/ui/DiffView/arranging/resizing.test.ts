import { expect, test } from 'vitest';

import { laidOut } from '../layout/laidOut.ts';
import { layout } from '../layout/reviewLayout.ts';
import { readingSpot } from '../scroll/readingSpot.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { scroller } from '../scroll/scroller.ts';
import { resizing } from './resizing.ts';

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

/**
 * Picks a line in the last of some files, of which the first has long lines. Then makes the window so
 * wide that none wraps.
 */
const widen = (rows: readonly number[], wrappedHeight: number, scrollTop: number) => {
  const pane = openPane();
  const heights = new Map([[0, wrappedHeight]]);
  const index = rows.length - 1;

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

  const laid = laidOut(() => layout(files, new Set(), heights, documents));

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
    width: { isSame: () => false, renew: () => true },
    heights: {
      forget() {
        heights.clear();
      },
      isDrawn: () => true,
      read: () => false,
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
  pane.node.scrollTop = scrollTop;

  const before = scrolling.scrollPosition();
  const place = { page: index, side: 'right', line: 40 } as const;

  spot.chosen = { index, settling: false, scroll: pane.node.scrollTop, viewport: 400 };
  spot.holdLine({ place, offset: 0, top: 0, index, scroll: before });
  sizes.followWidth();
  sizes.close();
  spot.checkChosen();

  return { spot, before, after: scrolling.scrollPosition() };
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
