import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { lineJump } from './lineJump.ts';

/** The page and the line where a selection starts and ends. */
type Ends = readonly [firstPage: number, firstLine: number, lastPage: number, lastLine: number];

/** Three short files, which are all on screen at once. */
const start = () => {
  const spot = {
    chosen: undefined as { index: number; change?: number } | undefined,
    checkChosen: () => undefined,
    returnTo: () => undefined,
  };

  const told: number[] = [];

  const parts = {
    node: { scrollTop: 0, clientHeight: 400 },
    laid: { plan: { starts: new Map([0, 1, 2].map((index) => [index, index * 100])) } },
    spot,
    list: { placeAtTop: () => ({ anchor: undefined, delta: 0, order: [0, 1, 2] }) },
    screen: { draw: () => undefined },
    clearSelection: () => undefined,
    cancelSwap: () => undefined,
    move: {
      pick: (index: number) => {
        told.push(index);
      },
    },
  };

  // SAFETY: Remembering a place and going back to it uses only these parts.
  const jump = lineJump(parts as unknown as Parameters<typeof lineJump>[0]);

  return { jump, spot, told };
};

test('going back finds the file that was current, also when another one is at the top', () => {
  const { jump, spot, told } = start();

  jump.remember();
  spot.chosen = { index: 1, change: 2 };
  jump.remember();
  spot.chosen = { index: 2 };

  jump.goBack();
  expect(spot.chosen).toMatchObject({ index: 1, change: 2, settling: false });
  expect(told).toEqual([1]);

  jump.goBack();
  expect(spot.chosen).toBeUndefined();
});

beforeEach(() => {
  vi.stubGlobal('reportError', (error: unknown) => {
    throw error;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const file = {
  path: 'a.ts',
  first: 0,
  pages: [100, 50, 30],
  label: 'Added',
  kind: 'addition',
  additions: 150,
  deletions: 0,
};

const page = (number: number, rows: number) => ({
  top: number * 100,
  height: 100,
  file,
  index: 0,
  page: number,
  rows,
});

const nothing = () => undefined;

/** Lines of one page as Pierre reads them, the removed ones first. */
const pageOf = (removed: number, added: number) => ({
  deletionLines: Array.from({ length: removed }, () => 'old'),
  additionLines: Array.from({ length: added }, () => 'new'),
  hunks: [
    {
      deletionStart: 1,
      additionStart: 1,
      hunkContent: [
        {
          type: 'change',
          deletions: removed,
          additions: added,
          deletionLineIndex: 0,
          additionLineIndex: 0,
        },
      ],
    },
  ],
});

/** A new file with 150 lines on two pages, whose last page can have fewer lines than rows. */
const startFile = ({ added = 50, hasEnd = true } = {}) => {
  const selections: Ends[] = [];
  const gone: number[] = [];
  let selected: readonly unknown[] = [];
  let isWaiting = !hasEnd;
  const blocks = [page(0, 100), page(1, 50)];

  const parts = {
    signal: new AbortController().signal,
    node: { scrollTop: 0, clientHeight: 400 },
    laid: { plan: { starts: new Map([[0, 0]]), blocks } },
    documents: { rendered: new Set() },
    gaps: { awaitsEnd: () => isWaiting },
    cache: { load: (number: number) => Promise.resolve(number) },
    diffOf: (_: unknown, number: number) =>
      [pageOf(0, 100), pageOf(50 - added, added), pageOf(0, 30)][number],
    late: {
      show: () => {
        blocks.push(page(2, 30));
      },
    },
    spot: { seekLine: nothing, current: 0, chosen: undefined, returnTo: nothing },
    screen: { draw: nothing, forget: nothing },
    move: { pick: () => gone.push(0), visit: nothing },
    list: { placeAtTop: () => ({ anchor: undefined, delta: 0, order: [0] }) },
    layout: () => 'unified',
    rowHeight: () => 20,
    open: nothing,
    selected: () => selected,
    clearSelection: () => {
      selected = [];
    },
    cancelSwap: nothing,
    settleLine: nothing,
    selectLines: (first: { page: number; line: number }, last: { page: number; line: number }) => {
      selected = [{ kind: 'code', side: 'right', first, last }];
      selections.push([first.page, first.line, last.page, last.line]);
    },
  };

  // SAFETY: Going to a line of code uses only these parts.
  const jump = lineJump(parts as unknown as Parameters<typeof lineJump>[0]);

  return {
    jump,
    selections,
    gone,
    clear: parts.clearSelection,
    learnEnd: () => {
      isWaiting = false;
    },
  };
};

const wait = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 50);
  });

test.for([
  ['one line', { line: 5, to: 5 }, [[0, 4, 0, 4]]],
  ['lines on two pages', { line: 5, to: 120 }, [[0, 4, 1, 19]]],
  ['a line past the end', { line: 999, to: 999 }, [[1, 49, 1, 49]]],
  ['a line without anything to select', { line: 5 }, []],
] as const)('going to %s selects as far as the file goes', async ([, aim, selections]) => {
  const { jump, selections: made } = startFile();

  jump.toLine(0, { side: 'right', opens: true, ...aim });
  await wait();

  expect(made).toEqual(selections);
});

test('a page with removed lines ends the selection at its last new line', async () => {
  const { jump, selections } = startFile({ added: 20 });

  jump.toLine(0, { side: 'right', opens: true, line: 999, to: 999 });
  await wait();

  expect(selections.at(-1)).toEqual([1, 19, 1, 19]);
});

test('a last page with only removed lines ends the selection on the page before it', async () => {
  const { jump, selections } = startFile({ added: 0 });

  jump.toLine(0, { side: 'right', opens: true, line: 5, to: 999 });
  await wait();

  expect(selections.at(-1)).toEqual([0, 4, 0, 99]);
});

test('the selection goes on to the end once that is there', async () => {
  const { jump, selections, gone, learnEnd } = startFile({ hasEnd: false });

  jump.toLine(0, { side: 'right', opens: true, line: 5, to: 999 });
  learnEnd();
  await wait();

  expect(selections.at(-1)).toEqual([0, 4, 2, 29]);
  // The first line was there already, so the reader stays where they scrolled to.
  expect(gone).toHaveLength(1);
});

test.for([
  ['drops the selection', 'clear'],
  ['goes back', 'back'],
] as const)('a reader who %s while the end is read is left alone', async ([, how]) => {
  const { jump, selections, gone, clear, learnEnd } = startFile({ hasEnd: false });

  jump.toLine(0, { side: 'right', opens: true, line: 5, to: 999 });

  if (how === 'clear') {
    clear();
  } else {
    jump.goBack();
  }

  learnEnd();
  await wait();

  expect(selections).toHaveLength(1);
  expect(gone).toHaveLength(1);
});
