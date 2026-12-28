import { expect, test } from 'vitest';

import { rowHeights } from '../../../kit/style/rowHeights.ts';
import { headerTolerance } from '../layout/reviewLayout.ts';
import { folding } from './folding.ts';

/** A review of three open files, of which none is viewed. */
const start = (scrolled = 0) => {
  const collapsed = new Set<number>();
  const states = { viewed: new Set<number>(), isViewed: (index: number) => viewed.has(index) };
  const { viewed } = states;
  const sought: number[] = [];

  const parts = {
    collapsed,
    states,
    listed: () => [0, 1, 2],
    laid: { startOf: () => 0 },
    spot: {
      current: 0,
      checkChosen: () => undefined,
      stopSettling: () => undefined,
      forgetChange: () => undefined,
      isBelow: () => false,
    },
    scroller: { scrollPosition: () => scrolled, seek: (top: number) => sought.push(top) },
    cancelSwap: () => undefined,
    showFiles: () => undefined,
    draw: () => undefined,
    report: () => undefined,
  };

  // SAFETY: Following the marks uses only these parts.
  const folds = folding(parts as unknown as Parameters<typeof folding>[0]);

  /** Views these files, and keeps some of them open for now. */
  const view = (indices: readonly number[], finishing: readonly number[] = []) => {
    const earlier = new Set(viewed);

    viewed.clear();
    indices.forEach((index) => viewed.add(index));
    folds.follow(earlier, finishing);

    return Array.from(collapsed);
  };

  return { view, sought, toggle: folds.toggle };
};

test('a viewed file closes at once, and opens when its mark is taken back', () => {
  const { view } = start();

  expect(view([1])).toEqual([1]);
  expect(view([])).toEqual([]);
});

test('a file that was just finished closes only when the review goes on', () => {
  const { view } = start();

  expect(view([1], [1])).toEqual([]);
  expect(view([1])).toEqual([1]);
});

test('a finished file stays open when its mark is taken back', () => {
  const { view } = start();

  view([1], [1]);
  expect(view([])).toEqual([]);
});

test('a viewed file that the reader opened again stays open when another is viewed', () => {
  const { view, toggle } = start();

  view([1]);
  toggle(1);
  expect(view([1, 2], [2])).toEqual([]);
  expect(view([1, 2])).toEqual([2]);
});

test('a closed file at the top stays the current one when a file below it closes', () => {
  const { toggle, sought } = start(rowHeights.fileHeader - 1);

  toggle(0);
  toggle(1);
  expect((sought.at(-1) ?? 0) + headerTolerance).toBeLessThan(rowHeights.fileHeader);
});
