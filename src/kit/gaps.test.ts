import { expect, test } from 'vitest';

import { gapStore } from './gaps.ts';
import type { From, HiddenLines, OldFile } from './gaps.ts';

const file = {
  first: 4,
  pages: [8, 8],
  gaps: [
    [1, 1, 50],
    [60, 61, 12],
    [80, 83],
  ],
} as const;

const facts: OldFile = {
  lines: 100,
  headings: [
    { gap: 0, line: 40, text: 'near()' },
    { gap: 1, line: 3, text: 'far()' },
  ],
};

const page = async (number: number) => 'page ' + number;

const store = (old: () => Promise<OldFile> = async () => facts) => {
  const asked: HiddenLines[] = [];
  const learned: number[] = [];

  const hidden = async (lines: HiddenLines) => {
    asked.push(lines);

    return 'opened';
  };

  const gaps = gapStore([file], page, { old, hidden }, new AbortController().signal, (index) => {
    learned.push(index);
  });

  return { gaps, asked, learned };
};

const learnedStore = async () => {
  const made = store();

  made.gaps.follow(new Set([0]));
  await expect.poll(() => made.learned).toEqual([0]);

  return made;
};

const placeOf = (lines: HiddenLines | undefined) => lines && [lines.old, lines.next, lines.lines];

test.for<[From, number[][], number[], number[][]]>([
  ['above', [[1, 1, 20]], [21, 21, 30], []],
  ['below', [], [1, 1, 30], [[31, 31, 20]]],
])('an arrow from %s opens the lines next to that code', ([from, above, hidden, below]) => {
  const { gaps } = store();

  gaps.open(0, 0, from);

  const parts = gaps.partsOf(0, 0);

  expect(parts.above.map(placeOf)).toEqual(above);
  expect(placeOf(parts.hidden)).toEqual(hidden);
  expect(parts.below.map(placeOf)).toEqual(below);
});

test('lines opened from both ends stay in order when the rest opens', () => {
  const { gaps } = store();

  gaps.open(0, 0, 'above');
  gaps.open(0, 0, 'below');
  gaps.open(0, 0, 'all');

  const { above, hidden, below } = gaps.partsOf(0, 0);

  expect(hidden).toBeUndefined();

  expect([...above, ...below].map(placeOf)).toEqual([
    [1, 1, 20],
    [21, 21, 10],
    [31, 31, 20],
  ]);
});

test('opened lines have page numbers of their own and are read as hidden lines', async () => {
  const { gaps, asked } = store();

  gaps.open(0, 1, 'all');

  const [opened] = gaps.partsOf(0, 1).above;

  expect(opened?.page).toBe(6);
  await expect(gaps.read(5)).resolves.toBe('page 5');
  await expect(gaps.read(6)).resolves.toBe('opened');
  expect(asked.map(placeOf)).toEqual([[60, 61, 12]]);
});

test('the end of a file shows once its length is known', async () => {
  const { gaps, learned } = store();

  expect(gaps.partsOf(0, 2).hidden).toBeUndefined();
  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);
  expect(gaps.partsOf(0, 2).hidden).toMatchObject({ lines: 21, above: true, below: false });
  expect(gaps.shown(0)).toBe('part');
});

test('asks for the length again when a file comes back after a failure', async () => {
  let attempts = 0;

  const { gaps, learned } = store(() => {
    attempts++;

    return attempts === 1 ? Promise.reject(new Error('Busy')) : Promise.resolve(facts);
  });

  gaps.follow(new Set([0]));
  gaps.follow(new Set([0]));
  gaps.follow(new Set());
  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);
  expect(attempts).toBe(2);
});

test('names the code below a gap until the line with that name shows', async () => {
  const { gaps } = await learnedStore();

  const heading = (gap: number) => {
    const { hidden } = gaps.partsOf(0, gap);

    return hidden && gaps.headingOf(hidden);
  };

  expect([heading(0), heading(1), heading(2)]).toEqual(['near()', 'far()', undefined]);
  gaps.open(0, 0, 'below');
  expect([heading(0), heading(1)]).toEqual([undefined, 'far()']);
  gaps.open(0, 0, 'above');
  expect(heading(1)).toBeUndefined();
});

const long = { first: 0, pages: [4], gaps: [[1, 1, 200] as const] };
const oldLong = async () => ({ lines: 204, headings: [] });
const text = async () => '';

test('opens a whole file in pages of a bounded size and closes it again', async () => {
  const learned: number[] = [];
  const { signal } = new AbortController();

  const gaps = gapStore([long], page, { old: oldLong, hidden: text }, signal, (index) => {
    learned.push(index);
  });

  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);
  gaps.openAll(0);

  const sizes = gaps.partsOf(0, 0).above.map(({ lines }) => lines);

  expect(sizes).toEqual([96, 96, 8]);
  expect(gaps.shown(0)).toBe('whole');
  gaps.closeAll(0);
  expect(gaps.partsOf(0, 0)).toMatchObject({ above: [], hidden: { lines: 200 }, below: [] });
  expect(gaps.shown(0)).toBe('part');
});

test('a copy that started before the lines closed can still read them', async () => {
  const { gaps } = store();

  gaps.open(0, 1, 'all');

  const [opened] = gaps.partsOf(0, 1).above;

  gaps.closeAll(0);
  await expect(gaps.read(opened?.page ?? 0)).resolves.toBe('opened');
});

test('lines that open again keep their page', () => {
  const { gaps } = store();

  const openedPages = () => {
    gaps.openAll(0);

    return gaps.partsOf(0, 1).above.map((opened) => opened.page);
  };

  const first = openedPages();

  gaps.closeAll(0);
  expect(openedPages()).toEqual(first);
});

test('a file opened before its length is known opens to the end', async () => {
  const { gaps, learned } = store();

  gaps.openAll(0);
  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);
  expect(gaps.partsOf(0, 2)).toMatchObject({ above: [{ lines: 21 }], hidden: undefined });
  expect(gaps.shown(0)).toBe('whole');
});

test('offers the rest of a file while its end is unknown', () => {
  const { gaps } = store();

  gaps.open(0, 0, 'all');
  gaps.open(0, 1, 'all');
  expect(gaps.shown(0)).toBe('part');
  gaps.openAll(0);
  expect(gaps.shown(0)).toBe('whole');
});

test('tries again to open a whole file after its length could not be read', async () => {
  let attempts = 0;

  const { gaps, learned } = store(() => {
    attempts++;

    return attempts === 1 ? Promise.reject(new Error('Busy')) : Promise.resolve(facts);
  });

  gaps.openAll(0);
  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);
  expect(gaps.shown(0)).toBe('part');
  gaps.openAll(0);
  await expect.poll(() => learned).toEqual([0, 0]);
  expect(gaps.partsOf(0, 2)).toMatchObject({ above: [{ lines: 21 }], hidden: undefined });
  expect(gaps.shown(0)).toBe('whole');
});

test('tells which hidden lines are open', () => {
  const { gaps } = store();

  gaps.open(0, 0, 'above');
  gaps.open(0, 0, 'below');
  gaps.open(0, 1, 'all');

  expect(gaps.openedIn(0)).toEqual([
    [1, 20],
    [31, 50],
    [61, 72],
  ]);
});
