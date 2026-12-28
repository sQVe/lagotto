import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { laidOut } from '../layout/laidOut.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { Stop } from '../layout/stops.ts';
import { scroller } from '../scroll/scroller.ts';
import { reviewDrawing } from './reviewDrawing.ts';

/** An element that only knows whether it is a field. */
class FakeElement {
  matches(selector: string): boolean {
    return selector.includes('textarea');
  }
}

const page = new EventTarget();
const nothing = () => undefined;

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Opens a review of two files, and draws it at its start. */
const openReview = () => {
  // SAFETY: Only its events are used.
  const root = new EventTarget() as HTMLElement;

  // SAFETY: Only its height and the place of its scroll bar are used.
  const node = { clientHeight: 400, scrollHeight: 0, scrollTop: 0 } as HTMLElement;

  // SAFETY: Only an attribute is written.
  const dock = { toggleAttribute: () => false } as unknown as HTMLElement;

  // SAFETY: Only its height is written.
  const track = { style: { height: '' } } as HTMLElement;

  const heights = new Map<number, number>();

  const files = [60, 60].map((additions, first) => ({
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
  const scrolling = scroller({ node, track, laid, moved: nothing });

  const spot = {
    checkChosen: nothing,
    current: 0,
    reached: 0,
    reachedDepth: 0,
    isInLastScreen: false,
    isAtNewFile: false,
    chosen: undefined,
    letGo() {
      spot.reached = -1;
    },
    active: () => spot.reached,
    held: undefined,
  };

  const told: number[] = [];
  /** The current change. */
  const at: { stop?: Stop | undefined } = {};

  const screen = reviewDrawing({
    root,
    node,
    dock,
    signal: new AbortController().signal,
    laid,
    mounted: new Map(),
    scroller: scrolling,
    spot,
    prefetcher: { hasPrefetchedDocs: () => false, schedule: nothing, update: nothing },
    needs: { collect: () => new Set(), followGaps: nothing },
    previews: { evict: nothing, takeBelow: () => false },
    swap: { cancel: nothing, draw: nothing },
    prune: nothing,
    announcing: {
      isHeldBack: () => false,
      tellFile: (index) => told.push(index),
      tellChange: nothing,
      add: nothing,
      forget: nothing,
    },
    reading: { now: () => at.stop },
    changes: { placeFrame: nothing, show: nothing, takeUnmeasured: () => [] },
    depths: { measure: nothing },
    buttons: { place: nothing },
    comments: { focus: nothing, mark: nothing, place: nothing },
    isReturning: () => false,
    paint: nothing,
    noteLine: nothing,
    leftEnd: nothing,
  });

  screen.draw();

  return {
    node,
    scrolling,
    screen,
    spot,
    told,
    /** Makes the first change of a file the current one, as after a scroll. */
    showChange(index: number) {
      const block = laid.plan.blocks.find((one) => one.index === index && one.page >= 0);

      at.stop = block && { block, row: 0, line: 1 };
      node.scrollTop += 10;
      screen.draw();
    },
    secondStart: laid.startOf(1),
    press(about: Partial<KeyboardEvent>) {
      for (const listening of [page, root]) {
        listening.dispatchEvent(Object.assign(new Event('keydown'), about));
      }
    },
    /** Scrolls to the end that is known now, as the browser does after End. */
    scrollToEnd() {
      node.scrollTop = scrolling.maximum();
      screen.draw();
    },
    /** Draws the last page, which by default is then higher than it was guessed to be. */
    drawLastPage(height = 3000) {
      heights.set(1, height);
      laid.renew();
      screen.draw();
    },
  };
};

test('goes on to the end after End when the last page is higher than it was guessed to be', () => {
  const { node, scrolling, press, scrollToEnd, drawLastPage } = openReview();

  press({ key: 'End' });
  scrollToEnd();
  drawLastPage();

  expect(node.scrollTop).toBe(scrolling.maximum());
});

test('goes on to the end after End when the last page is drawn on the way there', () => {
  const { node, scrolling, press, drawLastPage } = openReview();

  press({ key: 'End' });
  drawLastPage();

  expect(node.scrollTop).toBe(scrolling.maximum());
});

test.for(['keydown', 'pointerdown', 'wheel', 'resize'])(
  'stays at the same place when there was a %s after End',
  (type) => {
    const { node, press, scrollToEnd, drawLastPage } = openReview();

    press({ key: 'End' });
    scrollToEnd();

    const before = node.scrollTop;

    page.dispatchEvent(new Event(type));
    drawLastPage();

    expect(node.scrollTop).toBe(before);
  },
);

// SAFETY: It stands for an element, which the code only asks what it matches.
const field = new FakeElement() as unknown as EventTarget;

test.for([
  ['in a field', { key: 'End', composedPath: () => [field] }],
  ['with Shift', { key: 'End', shiftKey: true }],
] as const)('stays at the same place after End %s', ([, about]) => {
  const { node, press, drawLastPage } = openReview();

  press(about);
  drawLastPage();

  expect(node.scrollTop).toBe(0);
});

test('docks the next file up to two pixels before its start without scrolling', () => {
  const { node, screen, spot, secondStart } = openReview();

  node.scrollTop = secondStart - 3;
  screen.draw();
  expect(spot.current).toBe(0);

  node.scrollTop = secondStart - 2;
  screen.draw();
  expect(spot.current).toBe(1);
  expect(node.scrollTop).toBe(secondStart - 2);
});

test('makes the last file the current one at the end, where it cannot reach the top', () => {
  const { spot, told, scrollToEnd, drawLastPage } = openReview();

  drawLastPage(100);
  scrollToEnd();

  expect([spot.current, spot.reached, told.at(-1)]).toEqual([0, 1, 1]);
});

test('keeps the current file when the review gets longer below it, until the reader scrolls', () => {
  const { node, screen, spot, scrollToEnd, drawLastPage } = openReview();

  drawLastPage(100);
  scrollToEnd();
  drawLastPage(3000);

  expect(spot.reached).toBe(1);

  node.scrollTop -= 1;
  screen.draw();

  expect(spot.reached).toBe(0);
});

test('End makes the last file the current one when the reader is already at the end', () => {
  const { spot, press, scrollToEnd, drawLastPage } = openReview();

  drawLastPage(100);
  scrollToEnd();
  spot.reached = 0;
  press({ key: 'End' });

  expect(spot.reached).toBe(1);
});

test('the file of the current change is marked in the list, not the one at the top', () => {
  const { showChange, spot, told } = openReview();

  showChange(1);

  expect(spot.current).toBe(0);
  expect(spot.reached).toBe(1);
  expect(told).toEqual([0, 1]);
});

test('near the end, only a scroll that gets to another file says so', () => {
  const { drawLastPage, node, scrolling, screen, spot } = openReview();

  drawLastPage(100);

  const scrollTo = (top: number) => {
    node.scrollTop = top;
    screen.draw();

    return spot.isAtNewFile;
  };

  const end = scrolling.maximum();

  expect(scrollTo(end)).toBe(true);
  expect(scrollTo(end - 5)).toBe(false);
  expect(spot.isInLastScreen).toBe(true);
  expect(scrollTo(end - 390)).toBe(true);
  expect(scrollTo(end - 392)).toBe(false);
});
