import { expect, test } from 'vitest';

import { pressing } from './pressing.ts';

type Parts = Parameters<typeof pressing>[0];

const nothing = () => undefined;
const block = { top: 0, height: 80, file: { path: 'a.ts' }, index: 0, page: 0, rows: 4 };
const lines = { old: [], new: [[3, 3]] };

/** The diff at a place that N went to, with a change there or not. */
const placed: object = { index: 0, aim: { side: 'right', line: 3 } };

const start = ({ hasChange = true, viewed = false, chosen = placed } = {}) => {
  const told: unknown[] = [];
  const stop = { block, row: 1, line: 3 };
  const around = hasChange ? stop : undefined;

  const parts = {
    signal: new AbortController().signal,
    aside: false,
    mounted: new Map(),
    blocks: () => [block],
    marks: { linesOf: () => Promise.resolve(lines), left: () => 1, isStopViewed: () => viewed },
    selection: { now: () => [] },
    report: {
      lines: (picked: readonly { readonly index: number }[], isViewed: boolean, go: boolean) => {
        told.push(['lines', picked.map(({ index }) => index), isViewed, go]);
        presses.answer();
      },
      unchanged: () => told.push('unchanged'),
      skipped: () => told.push('skipped'),
      turned: () => told.push('turned'),
    },
    stops: {
      around: () => Promise.resolve(around),
      match: nothing,
      current: () => stop,
      numberOf: () => 1,
      chosen: nothing,
      after: nothing,
    },
    moveTo: () => told.push('moved'),
    pastMarked: () => told.push('moved'),
    picked: () => chosen,
    currentFile: () => 0,
    holdPlace: () => () => true,
    catchUp: nothing,
    // The mark finishes the file.
    isViewed: () => told.length > 0,
    isFinishing: () => false,
    isTurning: () => false,
    isHeldBack: () => false,
    isOnScreen: () => false,
  };

  // SAFETY: Space at a place in a list uses only these parts.
  const presses = pressing(parts as unknown as Parts);

  return { presses, told };
};

const wait = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 20);
  });

test('Space marks the place that a list led to and stays, also when that finishes the file', async () => {
  const { presses, told } = start();

  presses.stay(true);
  presses.pressPart();
  await wait();

  expect(told).toEqual([['lines', [0], true, true]]);
});

test('Space goes on again once the reader is at another change', async () => {
  const chosen: object = { index: 0, change: 1 };
  const { presses, told } = start({ chosen });

  presses.stay(true);
  presses.pressPart();
  await wait();

  expect(told).toEqual(['moved']);
});

test('Space takes the mark at the place away again', async () => {
  const { presses, told } = start({ viewed: true });

  presses.stay(true);
  presses.pressPart();
  await wait();

  expect(told).toEqual([['lines', [0], false, true]]);
});

test('Space marks no change nearby when the place itself did not change', async () => {
  const { presses, told } = start({ hasChange: false });

  presses.stay(true);
  presses.pressPart();
  await wait();

  expect(told).toEqual(['unchanged']);
});
