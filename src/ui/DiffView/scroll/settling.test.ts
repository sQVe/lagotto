import { expect, test } from 'vitest';

import type { Mounted } from '../mounted.ts';
import type { Chosen } from '../partMarks/currentStop.ts';
import { settling } from './settling.ts';

test('finds the place below marked paragraphs at once when their heights were guessed too high', () => {
  const guessed = 400;
  const measured = 290;
  const view = { scroll: guessed, planned: guessed, isMeasured: false };

  const chosen: Chosen = {
    index: 0,
    change: 1,
    marked: { change: 0 },
    settling: true,
    scroll: guessed,
    viewport: 500,
  };

  const element = { style: { height: '' } };
  const block = { index: 0, page: 0, top: 0, height: guessed, row: {} };

  const parts = {
    signal: new AbortController().signal,
    laid: {
      renew: () => {
        view.planned = view.isMeasured ? measured : guessed;
      },
    },
    mounted: new Map([[0, { element, block } as unknown as Mounted]]),
    scroller: {
      resize: () => undefined,
      scrollPosition: () => view.scroll,
      seek: (top: number) => {
        view.scroll = top;
      },
    },
    spot: { chosen, checkChosen: () => undefined },
    reading: {
      chosen: () => undefined,
      matchPlace: () => undefined,
      isWhole: () => true,
      keepDepth: () => undefined,
      topFor: () => view.planned,
    },
    heights: {
      measure: () => {
        const isNew = !view.isMeasured;

        view.isMeasured = true;

        return isNew;
      },
    },
    screen: { draw: () => undefined, isCurrent: () => true },
  };

  // SAFETY: Settling on a change uses only these parts.
  settling(parts as unknown as Parameters<typeof settling>[0]).settle();

  expect(view.scroll).toBe(measured);
  expect(chosen.settling).toBe(false);
});
