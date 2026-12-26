import { expect, test } from 'vitest';

import { laidOut } from '../layout/laidOut.ts';
import { layout } from '../layout/reviewLayout.ts';
import { readingSpot } from '../scroll/readingSpot.ts';
import { scroller } from '../scroll/scroller.ts';
import { resizing } from './resizing.ts';

const line = { page: 0, side: 'right', line: 40 } as const;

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

/** Scrolls to a line in a file with long lines, then makes the window so wide that none wraps. */
const widen = (rows: number, wrappedHeight: number, scrollTop: number) => {
  const pane = openPane();
  const heights = new Map([[line.page, wrappedHeight]]);
  const file = { label: 'Modified', kind: 'change', additions: rows, deletions: 0 };
  const files = [{ ...file, path: 'long.txt', first: line.page, pages: [rows] }];

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const laid = laidOut(() => layout(files, new Set(), heights, documents));
  const scrolling = scroller({ ...pane, laid, moved: () => undefined });

  const spot = readingSpot({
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

  spot.holdLine({ place: line, offset: 0, top: 0, index: 0, scroll: before });
  sizes.followWidth();
  sizes.close();

  return { held: spot.checkHeld()?.place, before, after: scrolling.scrollPosition() };
};

test('holds the line at the top when the review now ends above its place', () => {
  const { held, after } = widen(50, 3000, 2500);

  expect(held).toEqual(line);
  expect(after).toBe(550);
});

test('holds the line at the top when the scroll bar stands for less of a very long review', () => {
  const { held, before, after } = widen(3_000_000, 90_000_000, 10_000_000);

  expect(held).toEqual(line);
  expect(after).toBe(before);
});
