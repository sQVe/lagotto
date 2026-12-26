import { expect, test } from 'vitest';

import { laidOut } from '../layout/laidOut.ts';
import { layout } from '../layout/reviewLayout.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { listing } from './listing.ts';

const files = Array.from({ length: 2 }, (_, index) => ({
  first: index,
  path: String(index),
  pages: [10],
  label: 'Modified',
  kind: 'change',
  additions: 10,
  deletions: 0,
}));

/** Starts a review with these files in the diff, all of them closed, and says which code it shows. */
const startWith = (listed: readonly number[]) => {
  const collapsed = new Set(files.keys());
  const order = { listed };

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const laid = laidOut(() => layout(files, collapsed, new Map(), documents, order.listed));

  const list = listing({
    // SAFETY: A start only sets `inert` on the root, and reads neither the page nor the place.
    root: {} as HTMLElement,
    node: {} as HTMLElement,
    spot: {} as ReadingSpot,
    hasFiles: true,
    order,
    laid,
    scroller: { scrollPosition: () => 0, seek: () => undefined },
    topFor: laid.startOf,
    open: (index) => {
      collapsed.delete(index);
    },
    showFiles: laid.renew,
    draw: () => undefined,
  });

  list.start([]);

  return laid.plan.pages;
};

test('shows the code of the only file at the start, although it was closed', () => {
  expect(startWith([1])).toEqual([1]);
});

test('keeps closed files closed at the start when there are several', () => {
  expect(startWith([0, 1])).toEqual([]);
});
