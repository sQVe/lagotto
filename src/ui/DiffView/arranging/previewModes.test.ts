import { expect, test } from 'vitest';

import { laidOut } from '../layout/laidOut.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { Change } from '../partMarks/currentStop.ts';
import { readingSpot } from '../scroll/readingSpot.ts';
import { previewModes } from './previewModes.ts';

/** A preview that cannot be read, where the reader went to a change. */
const giveUpAt = (change: Change) => {
  const documents = {
    rendered: new Set([0]),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const file = {
    path: 'guide.md',
    label: 'Modified',
    kind: 'change',
    additions: 1,
    deletions: 0,
    first: 0,
    pages: [20],
  };

  const laid = laidOut(() => layout([file], new Set(), new Map(), documents));

  const spot = readingSpot({
    // SAFETY: Nothing is scrolled or looked up on screen.
    node: { scrollTop: 0, clientHeight: 400 } as HTMLElement,
    laid,
    mounted: new Map(),
    scroller: {
      movedFrom: () => 0,
      physicalScrollTop: () => 0,
      read: (top) => top,
      scrollPosition: () => 0,
      seek: () => undefined,
      viewHeight: () => 400,
    },
    rowHeight: () => 20,
    topFor: () => 0,
  });

  spot.chosen = { index: 0, change, settling: true, scroll: 0, viewport: 400 };

  previewModes({
    laid,
    documents,
    failed: new Set(),
    spot,
    layout: () => 'split',
    scrollPosition: () => 0,
    forgetSelection: () => undefined,
    waitForTop: () => false,
    refresh: () => undefined,
    openFile: () => undefined,
    holdRow: () => false,
  }).giveUp(0);

  return { chosen: spot.chosen, isRendered: documents.rendered.has(0) };
};

test('a preview that gives way to the source leaves no number of a change behind', () => {
  const { chosen, isRendered } = giveUpAt(2);

  expect(isRendered).toBe(false);
  expect(chosen.index).toBe(0);
  expect(chosen.change).toBeUndefined();
});

test('the reader still gets to the last change when its preview gives way to the source', () => {
  expect(giveUpAt('last').chosen.change).toBe('last');
});
