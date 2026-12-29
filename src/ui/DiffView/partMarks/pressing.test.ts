import { expect, test } from 'vitest';

import { pressing } from './pressing.ts';

type Parts = Parameters<typeof pressing>[0];

const nothing = () => undefined;
const settled = { isPicking: () => false, isStarting: () => false };
const block = { top: 0, height: 80, file: { path: 'a.ts' }, index: 0, page: 0, rows: 4 };
const lines = { old: [], new: [[3, 3]] };

/** The diff at a place that N went to, with a change there or not. */
const placed: object = { index: 0, aim: { side: 'right', line: 3 } };

const start = ({
  hasChange = true,
  viewed = false,
  chosen = placed,
  overrides = {},
}: { hasChange?: boolean; viewed?: boolean; chosen?: object; overrides?: object } = {}) => {
  const told: unknown[] = [];
  const stop = { block, row: 1, line: 3 };
  const around = hasChange ? stop : undefined;

  const parts = {
    signal: new AbortController().signal,
    aside: false,
    mounted: new Map(),
    blocks: () => [block],
    layout: () => 'split',
    marks: { linesOf: () => Promise.resolve(lines), left: () => 1, isStopViewed: () => viewed },
    selection: { ...settled, selected: () => [] },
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
      numberAt: () => 1,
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
    ...overrides,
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

test('after a selection over two files, Space goes on from the change in the last one', async () => {
  const last = { ...block, index: 1, top: 80, page: 1 };
  const picked = [block, last].map(({ index }) => ({ index, lines }));
  const asked: unknown[] = [];

  const { presses } = start({
    overrides: {
      blocks: () => [block, last],
      isViewed: () => false,
      marks: {
        isViewed: () => false,
        nextFrom: (index: number, change: number) => {
          asked.push([index, change]);

          return Promise.resolve(undefined);
        },
      },
      selection: {
        ...settled,
        selected: () => [{ kind: 'code', pages: [] }],
        hold: () => () => true,
        clear: nothing,
      },
      buttons: {
        read: () =>
          Promise.resolve({
            found: { picked, first: { block, row: 9 }, last: { block: last, row: 0 } },
            isLatest: true,
          }),
      },
      stops: {
        wholeAt: nothing,
        // The first file has more changes above the selection.
        numberAt: ({ block: { index } }: { block: { index: number } }) => (index === 1 ? 0 : 2),
      },
    },
  });

  presses.pressPart();
  await wait();

  expect(asked).toEqual([[1, 0]]);
});

const changed = (side: string, row: number, isViewed: boolean) => ({
  side,
  page: 0,
  line: row,
  top: 0,
  row,
  isViewed,
});

const codeAt = (side: string, row: number) => {
  const place = { page: 0, line: row };

  return { kind: 'code', side, first: place, last: place, pages: [0] };
};

/** A change with some lines, of which the first is selected. */
const select = ({
  viewed = [false, false],
  isLast = false,
  at = 0,
  aside = false,
  next = 1,
  leaves = false,
  removed = 0,
  also = [] as readonly object[],
  first = 0,
} = {}) => {
  const told: unknown[] = [];
  const stop = { block, row: 0, line: 1 };
  const marked = [...viewed];
  let version = 0;

  const row = viewed.length - 1;
  const selectedRow = isLast ? row : at;

  const parts = {
    signal: new AbortController().signal,
    aside,
    mounted: new Map(),
    blocks: () => [block],
    layout: () => 'split',
    marks: {
      isViewed: () => marked[selectedRow],
      isStopViewed: () => false,
      left: () => 1,
      changeAt: () => stop,
      changedBetween: () =>
        Promise.resolve([
          ...Array.from({ length: removed }, (_, index) => changed('left', index, false)),
          ...marked.map((isViewed, index) => changed('right', index, isViewed)),
        ]),
      nextFrom: (_: number, from: number) => {
        told.push(['next from', from]);

        return Promise.resolve(next);
      },
    },
    selection: {
      ...settled,
      selected: () => [codeAt('right', selectedRow), ...also],
      hold: () => {
        const held = version;

        return () => held === version;
      },
      clear: () => told.push('cleared'),
      goOn: ({ side, line }: { readonly side: string; readonly line: number }) =>
        told.push(['selected ' + side, line]),
    },
    buttons: {
      leave: () => false,
      read: () =>
        Promise.resolve({
          isLatest: true,
          found: {
            picked: [{ index: 0, lines }],
            first: { block, row: first },
            last: { block, row: selectedRow },
          },
        }),
    },
    report: {
      lines: () => {
        marked[selectedRow] = true;
        told.push('marked');

        if (leaves) {
          version += 1;
        }

        presses.answer();
      },
      skipped: () => told.push('went to the next file'),
    },
    // The change has three parts. Others come before and after it.
    stops: {
      numberAt: (place: { readonly row: number }) => (place.row < 0 ? 0 : 1),
      wholeAt: () => ({ start: stop, parts: [0, 1, 2], after: 3 }),
    },
    moveTo: nothing,
    pastMarked: (...given: readonly unknown[]) => told.push(['went to', given[2]]),
    picked: nothing,
    currentFile: () => 0,
    holdPlace: () => () => true,
    catchUp: nothing,
    isViewed: () => false,
    isFinishing: () => false,
    isTurning: () => false,
    isHeldBack: () => false,
    isOnScreen: () => true,
  };

  // SAFETY: Space on selected lines uses only these parts.
  const presses = pressing(parts as unknown as Parts);

  return { presses, told };
};

test('Space marks the selected line and selects the next one', async () => {
  const { presses, told } = select();

  presses.pressPart();
  await wait();

  expect(told).toEqual(['marked', ['selected right', 1]]);
});

test('Space goes on in the version of the lowest selected line, whichever was picked last', async () => {
  const { presses, told } = select({
    viewed: [true, false, false],
    at: 1,
    removed: 3,
    also: [codeAt('left', 0)],
  });

  presses.pressPart();
  await wait();

  expect(told).toEqual(['marked', ['selected right', 2]]);
});

test('Space goes on to the next change after the last line', async () => {
  const { presses, told } = select({ viewed: [true, false], isLast: true, next: 3 });

  presses.pressPart();
  await wait();

  expect(told).toEqual(['marked', 'cleared', ['next from', 1], ['went to', 3]]);
});

test('Space after lines of two changes goes on from the last one, not back to the first', async () => {
  const { presses, told } = select({ viewed: [true, false], isLast: true, next: 3, first: -2 });

  presses.pressPart();
  await wait();

  expect(told).toEqual(['marked', 'cleared', ['next from', 1], ['went to', 3]]);
});

test('Space leaves a skipped line behind and goes on to the next change', async () => {
  const { presses, told } = select({ isLast: true, next: 3 });

  presses.pressPart();
  await wait();

  expect(told).toEqual(['marked', 'cleared', ['next from', 3], ['went to', 3]]);
});

test('Space goes on to the next file when only the skipped line is left', async () => {
  const { presses, told } = select({ isLast: true, next: 0 });

  presses.pressPart();
  await wait();

  expect(told).toEqual(['marked', 'cleared', ['next from', 3], 'went to the next file']);
});

test('Space goes back to the skipped line beside the main diff, where the review never goes on', async () => {
  const { presses, told } = select({ isLast: true, next: 0, aside: true });

  presses.pressPart();
  await wait();

  expect(told).toEqual(['marked', 'cleared', ['next from', 3], ['went to', 0]]);
});

test('Space keeps what the reader selected while the line was marked', async () => {
  const { presses, told } = select({ leaves: true });

  presses.pressPart();
  await wait();

  expect(told).not.toContain('cleared');
  expect(told).not.toContainEqual(['selected right', 1]);
});

test.each(['isPicking', 'isStarting'])(
  'Space waits for what is about to be selected: %s',
  async (step) => {
    const { presses, told } = start({
      overrides: { selection: { ...settled, selected: () => [], [step]: () => true } },
    });

    presses.pressPart();
    await wait();

    expect(told).toEqual([]);
  },
);
