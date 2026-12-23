import { expect, test } from 'vitest';

import type { Mark, Part } from '../core/review.ts';
import { addLines, linesFrom } from '../lineRanges.ts';
import { turnLines, turnViewed, withFailed, withoutSaved } from './viewed.ts';

const start = {
  review: {
    files: [
      { additions: 3, deletions: 1 },
      { additions: 2, deletions: 0 },
    ],
  },
  listed: [0, 1],
  viewed: new Array<number>(),
  parts: new Array<typeof Part.Type>(),
  changed: new Array<number>(),
  unsavedMarks: new Array<typeof Mark.Type>(),
};

const removed = linesFrom([4], []);
const added = linesFrom([], [4, 5, 6]);
const middle = linesFrom([], [5]);

test('the last lines of a file mark all of it, and the next file follows', () => {
  const some = turnLines(start, [{ index: 0, lines: added }], true);

  expect(some.model).toMatchObject({ viewed: [], parts: [{ index: 0, lines: added, left: 1 }] });
  expect(some.marks).toEqual([{ index: 0, viewed: true, lines: added }]);
  expect(some.next).toBeUndefined();

  const rest = turnLines(some.model, [{ index: 0, lines: removed }], true);

  expect(rest.model).toMatchObject({ viewed: [0], parts: [] });
  expect(rest.marks).toEqual([{ index: 0, viewed: true, lines: removed }]);
  expect(rest.next).toBe(1);
});

test('lines that are viewed already do not count twice', () => {
  const once = turnLines(start, [{ index: 0, lines: middle }], true);
  const again = turnLines(once.model, [{ index: 0, lines: added }], true);

  expect(again.model.parts).toEqual([{ index: 0, lines: added, left: 1 }]);
});

test('a line taken back opens a viewed file, and the other lines stay viewed', () => {
  const whole = turnViewed(start, 0);
  const without = turnLines(whole.model, [{ index: 0, lines: middle }], false);

  expect(without.model).toMatchObject({ viewed: [], parts: [{ index: 0, left: 1 }] });
  expect(without.marks).toEqual([{ index: 0, viewed: false, lines: middle }]);

  const back = turnLines(without.model, [{ index: 0, lines: middle }], true);

  expect(back.model).toMatchObject({ viewed: [0], parts: [] });
});

test('marks of several files at once go on after the last of them', () => {
  const picked = [
    { index: 0, lines: added },
    { index: 1, lines: linesFrom([], [1, 2]) },
  ];

  const both = turnLines(start, picked, true);

  expect(both.model).toMatchObject({ viewed: [1], parts: [{ index: 0, left: 1 }] });
  expect(both.next).toBe(0);
});

test('lines that were not saved go along with the next mark, as they are by then', () => {
  const marked = turnLines(start, [{ index: 0, lines: added }], true);
  const unsavedMarks = withFailed(marked.model, marked.marks);
  const next = turnLines({ ...marked.model, unsavedMarks }, [{ index: 0, lines: middle }], false);

  expect(next.model.unsavedMarks).toEqual([]);

  // The marks apply in order, so saving them gives what the page shows.
  const saved = turnLines(start, [{ index: 0, lines: linesFrom([], [4, 6]) }], true);

  expect(next.model.parts).toEqual(saved.model.parts);
  expect(next.marks).toContainEqual({ index: 0, viewed: true, lines: linesFrom([], [4, 6]) });
  expect(next.marks).toContainEqual({ index: 0, viewed: false, lines: middle });
});

test('a mark on the whole file replaces lines that were not saved', () => {
  const unsavedMarks = [{ index: 0, viewed: true, lines: middle }];

  expect(turnViewed({ ...start, unsavedMarks }, 0).marks).toEqual([{ index: 0, viewed: true }]);
});

test('taking away the last viewed line leaves a file without marks', () => {
  const some = turnLines(start, [{ index: 0, lines: middle }], true);
  const none = turnLines(some.model, [{ index: 0, lines: middle }], false);

  expect(none.model).toMatchObject({ viewed: [], parts: [] });

  // Nor does a rendered document keep one for the lines that it does not show.
  const whole = turnViewed(start, 0).model;
  const all = turnLines(whole, [{ index: 0, lines: addLines(removed, added) }], false);

  expect(all.model).toMatchObject({ viewed: [], parts: [] });
});

test('a saved mark covers what it holds, and no more', () => {
  const small = { index: 0, viewed: true, lines: middle };
  const large = { index: 0, viewed: true, lines: added };

  expect(withoutSaved([small], [large])).toEqual([]);
  expect(withoutSaved([small], [{ index: 0, viewed: true }])).toEqual([]);
  expect(withoutSaved([large], [small])).toEqual([large]);
  expect(withoutSaved([{ index: 0, viewed: true }], [large])).toEqual([{ index: 0, viewed: true }]);
  expect(withoutSaved([small], [{ index: 0, viewed: false }])).toEqual([small]);
});
