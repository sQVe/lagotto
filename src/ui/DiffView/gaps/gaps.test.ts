import { expect, test } from 'vitest';

import type { HiddenLines, OldFile } from '../../../core/review.ts';
import type { PagedFile } from '../layout/place.ts';
import { gapStore } from './gaps.ts';
import type { From } from './gaps.ts';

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

test('reads a few files ahead at a time, in their order, and drops those left behind', async () => {
  const asked: number[] = [];
  const answers = new Map<number, () => void>();
  const signals = new Map<number, AbortSignal>();

  const old = (index: number, signal: AbortSignal) => {
    const { promise, resolve } = Promise.withResolvers<OldFile>();

    asked.push(index);
    signals.set(index, signal);

    answers.set(index, () => {
      resolve(facts);
    });

    return promise;
  };

  const files = Array.from({ length: 9 }, () => file);
  const readers = { old, hidden: async () => '' };
  const { signal } = new AbortController();
  const gaps = gapStore(files, page, readers, signal, () => undefined);

  gaps.follow(new Set([3]), [4, 5, 6, 7, 8]);
  expect(asked).toEqual([3, 4, 5, 6]);
  expect([gaps.isAsking(3), gaps.isAsking(7)]).toEqual([true, false]);

  answers.get(3)?.();
  await expect.poll(() => asked).toEqual([3, 4, 5, 6, 7]);
  expect(gaps.isAsking(3)).toBe(false);

  gaps.follow(new Set([6]), [7, 8]);

  expect([4, 5, 6, 7].map((index) => signals.get(index)?.aborted)).toEqual([
    true,
    true,
    false,
    false,
  ]);

  expect(asked).toEqual([3, 4, 5, 6, 7, 8]);
});

test('asks again near the screen for a file that failed while it was ahead', async () => {
  let attempts = 0;

  const { gaps, learned } = store(() => {
    attempts++;

    return attempts === 1 ? Promise.reject(new Error('Busy')) : Promise.resolve(facts);
  });

  gaps.follow(new Set(), [0]);
  await expect.poll(() => gaps.isAsking(0)).toBe(false);
  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);
  gaps.follow(new Set([0]));
  expect(attempts).toBe(2);
});

test('names the code below a gap until the line with that name shows', async () => {
  const { gaps } = await learnedStore();

  const heading = (gap: number) => {
    const { hidden } = gaps.partsOf(0, gap);

    return hidden && gaps.headingOf(hidden)?.text;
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

// The hunk in the middle changes only whitespace, so the other diff hides it too.
const spaced = {
  ...file,
  quiet: {
    first: 20,
    pages: [8],
    gaps: [
      [1, 1, 71],
      [80, 83],
    ],
    additions: 1,
    deletions: 0,
    starts: { quiet: [[72, 73]], whole: [] },
  },
} satisfies PagedFile;

const twoHeadings = async () => ({
  ...facts,
  quietHeadings: [{ gap: 0, line: 45, text: 'quiet()' }],
});

const spacedStore = () => {
  const { quiet } = spaced;
  const drawn: PagedFile[] = [spaced];
  const asked: HiddenLines[] = [];

  const hidden = async (lines: HiddenLines) => {
    asked.push(lines);

    return 'opened';
  };

  const { signal } = new AbortController();
  const readers = { old: twoHeadings, hidden };
  const gaps = gapStore(drawn, page, readers, signal, () => undefined);

  const turn = (isQuiet: boolean) => {
    drawn[0] = isQuiet ? { ...spaced, ...quiet, isQuiet } : spaced;
    gaps.turn(0);
  };

  return { gaps, asked, turn };
};

test('opened lines stay open in the other diff, and read as the new version there', async () => {
  const { gaps, asked, turn } = spacedStore();

  gaps.open(0, 0, 'above');
  turn(true);

  const [opened] = gaps.partsOf(0, 0).above;

  expect(placeOf(opened)).toEqual([1, 1, 20]);
  expect(opened?.page).toBeGreaterThan(20);
  expect(placeOf(gaps.partsOf(0, 0).hidden)).toEqual([21, 21, 51]);
  await gaps.read(opened?.page ?? 0);
  expect(asked).toMatchObject([{ old: 1, quiet: true }]);
});

test('turning back opens the lines that the other diff could not', () => {
  const { gaps, turn } = spacedStore();

  // These lines are in the middle of what the other diff hides.
  gaps.open(0, 0, 'below');
  turn(true);
  expect(gaps.partsOf(0, 0)).toMatchObject({ above: [], below: [] });
  turn(false);

  const { below } = gaps.partsOf(0, 0);

  expect(below.map(placeOf)).toEqual([[31, 31, 20]]);
});

test('a whole file stays whole in either diff', () => {
  const { gaps, turn } = spacedStore();

  gaps.openAll(0);
  turn(true);
  expect(gaps.shown(0)).toBe('whole');
  gaps.closeAll(0);
  turn(false);
  expect(gaps.shown(0)).toBe('part');
});

test('names the code below a gap as the diff that is drawn has it', async () => {
  const { gaps, turn } = spacedStore();

  const heading = () => {
    const { hidden } = gaps.partsOf(0, 0);

    return hidden && gaps.headingOf(hidden)?.text;
  };

  gaps.follow(new Set([0]));
  await expect.poll(heading).toBe('near()');
  turn(true);
  expect(heading()).toBe('quiet()');
});

test('opens lines again at the end of a file once its length is known', async () => {
  const drawn: PagedFile[] = [
    {
      first: 0,
      pages: [5, 5],
      gaps: [
        [1, 1, 10],
        [20, 20, 30],
        [60, 60],
      ],
    },
  ];

  const readers = { old: async () => ({ lines: 80, headings: [] }), hidden: async () => '' };
  const { signal } = new AbortController();
  const gaps = gapStore(drawn, page, readers, signal, () => undefined);

  gaps.open(0, 1, 'above');

  drawn[0] = {
    first: 2,
    pages: [5],
    isQuiet: true,
    gaps: [
      [1, 1, 10],
      [20, 20],
    ],
  };

  gaps.turn(0);
  expect(gaps.partsOf(0, 1).above).toEqual([]);
  gaps.follow(new Set([0]));
  await expect.poll(() => gaps.partsOf(0, 1).above.map(placeOf)).toEqual([[20, 20, 20]]);
});

test('a newer version of the review keeps the same lines open', async () => {
  const older = await learnedStore();

  older.gaps.open(0, 0, 'below');
  older.gaps.open(0, 2, 'above');

  // Two lines more at the top of the file, and a change that splits the hidden lines at the end.
  const newer: PagedFile = {
    first: 0,
    pages: [8],
    gaps: [
      [1, 3, 50],
      [80, 85, 8],
      [94, 99],
    ],
  };

  const gaps = gapStore(
    [newer],
    page,
    { old: async () => facts, hidden: async () => '' },
    new AbortController().signal,
    () => undefined,
    older.gaps.keep(),
  );

  const below = (gap: number) => gaps.partsOf(0, gap).below.map(placeOf);
  const above = (gap: number) => gaps.partsOf(0, gap).above.map(placeOf);

  expect(below(0)).toEqual([[31, 33, 20]]);
  expect(above(1)).toEqual([[80, 85, 8]]);
  expect(gaps.awaitsEnd(0)).toBe(true);

  gaps.follow(new Set([0]));
  await expect.poll(() => gaps.awaitsEnd(0)).toBe(false);
  expect(above(2)).toEqual([[94, 99, 6]]);
});

test('one gap opens to nested starts, then the end above, without crossing into another gap', async () => {
  const scopes = [
    { name: 'before', first: 20, start: 20, last: 62 },
    { name: 'outer', first: 65, start: 65, last: 99 },
    { name: 'inner', first: 69, start: 68, last: 90 },
  ];

  const { gaps, learned } = store(async () => ({ ...facts, scopes }));

  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);

  const drawn: number[] = [];

  gaps.readScopes(0, (index) => {
    drawn.push(index);
  });

  await expect.poll(() => drawn).toEqual([0]);

  const press = () => {
    const { hidden } = gaps.partsOf(0, 1);
    const edge = hidden && gaps.edgeOf(hidden);

    if (edge) {
      gaps.open(0, 1, edge.from, edge.lines);
    }

    return edge;
  };

  expect(press()).toEqual({ name: 'inner', from: 'below', lines: 4 });
  expect(press()).toEqual({ name: 'outer', from: 'below', lines: 3 });
  expect(press()).toEqual({ name: 'before', from: 'above', lines: 3 });
  expect(press()).toBeUndefined();
  expect(placeOf(gaps.partsOf(0, 1).hidden)).toEqual([63, 64, 2]);
  expect(placeOf(gaps.partsOf(0, 2).hidden)).toEqual([80, 83, 21]);
});

test('idle passes do not repeat a failed scope lookup in the same review', async () => {
  let attempts = 0;

  const { gaps } = store(() => {
    attempts++;

    return Promise.reject(new Error('Busy'));
  });

  const drawn: number[] = [];

  const redraw = (index: number) => {
    drawn.push(index);
  };

  gaps.readScopes(0, redraw);

  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

  gaps.readScopes(0, redraw);
  expect(attempts).toBe(1);
  expect(drawn).toEqual([]);
});

const about = (name: string) => ({ sentence: name + ' works.', comment: name + ' works. Always.' });

const readNothing = async () => '';

const scopedStore = async (scopes: OldFile['scopes'], edits: PagedFile['edits']) => {
  const headings = [{ gap: 1, line: 12, text: 'outer()' }];
  const old = async () => ({ ...facts, headings, ...(scopes ? { scopes } : {}) });
  const { signal } = new AbortController();
  const learned: number[] = [];

  const gaps = gapStore(
    [{ ...file, ...(edits ? { edits } : {}) }],
    page,
    { old, hidden: readNothing },
    signal,
    (index) => {
      learned.push(index);
    },
  );

  gaps.follow(new Set([0]));
  await expect.poll(() => learned).toEqual([0]);

  gaps.readScopes(0, (index) => {
    learned.push(index);
  });

  await expect.poll(() => learned).toEqual([0, 0]);

  const edgeOf = (gap: number) => {
    const { hidden: left } = gaps.partsOf(0, gap);

    return left && gaps.edgeOf(left);
  };

  const headingOf = (gap: number) => {
    const { hidden: left } = gaps.partsOf(0, gap);

    return left && gaps.headingOf(left);
  };

  return { gaps, edgeOf, headingOf };
};

test('only the gap that hides the comment of a changed function gives its sentence', async () => {
  const outer = { name: 'outer', start: 10, first: 12, last: 95, about: about('outer') };
  const { gaps, edgeOf, headingOf } = await scopedStore([outer], [[0, 75, 1, 76, 1]]);
  const { sentence, comment } = outer.about;

  expect(edgeOf(0)).toEqual({ name: 'outer', from: 'below', lines: 41, sentence, comment });
  expect(edgeOf(1)).toBeUndefined();
  expect(headingOf(1)).toEqual({ text: 'outer', comment });
  expect(edgeOf(2)).toEqual({ name: 'outer', from: 'above', lines: 16, comment });

  gaps.open(0, 0, 'below', 40);
  expect(edgeOf(0)).toBeUndefined();
});

test('a gap inside a nested function names that one and not what Git found', async () => {
  const outer = { name: 'outer', start: 10, first: 12, last: 95, about: about('outer') };
  const inner = { name: 'inner', start: 30, first: 31, last: 90, about: about('inner') };
  const { gaps, headingOf } = await scopedStore([outer, inner], [[0, 54, 1, 54, 1]]);

  expect(headingOf(1)).toEqual({ text: 'inner', comment: inner.about.comment });
  gaps.open(0, 0, 'below', 21);
  expect(headingOf(1)).toBeUndefined();
});

test('a gap after a function keeps what Git found, without the comment', async () => {
  const outer = { name: 'outer', start: 10, first: 12, last: 40, about: about('outer') };
  const { headingOf } = await scopedStore([outer], [[0, 54, 1, 54, 1]]);

  expect(headingOf(1)).toEqual({ text: 'outer()' });
});

test('a comment just above the visible start of its function is what a press opens', async () => {
  const near = { name: 'near', start: 48, first: 51, last: 58, about: about('near') };
  const { gaps, edgeOf } = await scopedStore([near], [[0, 54, 1, 54, 1]]);

  expect(edgeOf(0)).toEqual({ name: 'near', from: 'below', lines: 3, ...near.about });
  gaps.open(0, 0, 'below', 3);
  expect(edgeOf(0)).toBeUndefined();
});

test.for<[string, number[], string?]>([
  ['a changed line', [58, 1], 'near works.'],
  ['a line added before the last one', [58, 0], 'near works.'],
  ['a line added below it', [59, 0]],
  ['a changed line below it', [59, 1]],
])('says what a function is about for %s', async ([, [old = 0, removed = 0], sentence]) => {
  const near = { name: 'near', start: 40, first: 42, last: 58, about: about('near') };
  const { edgeOf } = await scopedStore([near], [[0, old, removed, old, 1]]);

  expect(edgeOf(0)?.name).toBe('near');
  expect(edgeOf(0)?.sentence).toBe(sentence);
});

test('a function without a comment does not take that of the one around it', async () => {
  const outer = { name: 'outer', start: 10, first: 12, last: 95, about: about('outer') };
  const inner = { name: 'inner', start: 30, first: 30, last: 90 };
  const { gaps, edgeOf } = await scopedStore([outer, inner], [[0, 54, 1, 54, 1]]);

  expect(edgeOf(0)).toEqual({ name: 'inner', from: 'below', lines: 21 });
  gaps.open(0, 0, 'below', 21);
  expect(edgeOf(0)).toMatchObject({ name: 'outer', sentence: 'outer works.' });
});
