import { expect, test } from 'vitest';

import { addLines, everyLine, linesFrom, removeLines } from '../core/lineRanges.ts';
import type { Mark, Part, Queued } from '../core/review.ts';
import { markViewed, readViewed } from '../core/viewed/viewed.ts';
import { turnLines, turnViewed, withFailed, withLeft, withoutSaved } from './viewed.ts';

const start = {
  review: {
    files: [
      { additions: 3, deletions: 1 },
      { additions: 2, deletions: 0 },
    ],
  },
  choices: { hideWhitespace: true },
  exposed: new Array<number>(),
  listed: [0, 1],
  viewed: new Array<number>(),
  parts: new Array<typeof Part.Type>(),
  replaced: new Array<typeof Part.Type>(),
  changed: new Array<number>(),
  queue: new Array<typeof Queued.Type>(),
  cleared: [],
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

test('taking back the mark of a whole file keeps the lines that were viewed before it', () => {
  const some = turnLines(start, [{ index: 0, lines: middle }], true);
  const whole = turnViewed(some.model, 0);

  expect(whole.model).toMatchObject({ viewed: [0], parts: [] });

  const back = turnViewed(whole.model, 0);

  expect(back.model).toMatchObject({ viewed: [], parts: [{ index: 0, lines: middle, left: 3 }] });

  expect(back.marks).toEqual([
    { index: 0, viewed: true, lines: middle },
    { index: 0, viewed: false, lines: removeLines(everyLine, middle) },
  ]);

  const again = turnViewed(turnViewed(back.model, 0).model, 1);

  expect(turnViewed(again.model, 1).marks).toEqual([{ index: 1, viewed: false }]);
});

test('taking back a mark twice leaves as many lines as were taken back in between', () => {
  const taken = turnLines(turnViewed(start, 0).model, [{ index: 0, lines: added }], false);
  const back = turnViewed(turnViewed(taken.model, 0).model, 0);

  expect(back.model).toMatchObject({ viewed: [], parts: [{ index: 0, left: 3 }] });

  const one = turnLines(back.model, [{ index: 0, lines: middle }], true);

  expect(one.model).toMatchObject({ viewed: [], parts: [{ index: 0, left: 2 }] });
});

test('a line taken back from a viewed file replaces the lines that were viewed before it', () => {
  const some = turnLines(start, [{ index: 0, lines: middle }], true);
  const whole = turnViewed(some.model, 0);
  const without = turnLines(whole.model, [{ index: 0, lines: removed }], false);
  const rest = turnLines(without.model, [{ index: 0, lines: removed }], true);

  expect(turnViewed(rest.model, 0).model).toMatchObject({ viewed: [], parts: [] });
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

// Old line 5 and new lines 5 to 7 change in the whole diff. Without whitespace, new lines 6 and 8 do.
const quiet = { all: linesFrom([5], [5, 6, 7]), shown: linesFrom([], [6, 8]) };

const spaced = {
  ...start,
  review: {
    files: [
      { additions: 3, deletions: 1, quiet },
      { additions: 1, deletions: 0 },
    ],
  },
};

const exposed = { ...spaced, exposed: [0] };

test('the changed lines on screen finish a file while whitespace changes hide', () => {
  const some = turnLines(spaced, [{ index: 0, lines: linesFrom([], [6]), quiet: true }], true);

  expect(some.model.parts).toMatchObject([{ index: 0, left: 1 }]);
  expect(some.marks).toMatchObject([{ index: 0, viewed: true, quiet: true }]);

  const rest = turnLines(some.model, [{ index: 0, lines: linesFrom([], [8]), quiet: true }], true);

  expect(rest.model).toMatchObject({ viewed: [0], parts: [] });
  expect(rest.next).toBe(1);
});

test('the same lines leave a file unfinished while its whitespace changes show', () => {
  const some = turnLines(exposed, [{ index: 0, lines: linesFrom([], [6]) }], true);

  expect(some.model.parts).toMatchObject([{ index: 0, left: 3 }]);
  expect(some.marks).toEqual([{ index: 0, viewed: true, lines: linesFrom([], [6]) }]);
});

test('keeps a viewed line that is hidden now, and counts it again once it shows', () => {
  const hidden = linesFrom([5], [5]);
  const some = turnLines(exposed, [{ index: 0, lines: hidden }], true).model;
  const hiding = withLeft({ ...some, exposed: [] });

  expect(hiding.parts).toEqual([{ index: 0, lines: hidden, left: 2 }]);

  const seen = [{ index: 0, lines: linesFrom([], [6]) }];
  const back = turnLines(turnLines(hiding, seen, true).model, seen, false).model;

  expect(back.parts).toEqual([{ index: 0, lines: hidden, left: 2 }]);
  expect(withLeft({ ...back, exposed: [0] }).parts).toEqual([{ index: 0, lines: hidden, left: 2 }]);
});

test('a line taken back while whitespace changes hide leaves the hidden ones viewed', () => {
  const whole = turnViewed(spaced, 0).model;
  const some = turnLines(whole, [{ index: 0, lines: linesFrom([], [6]) }], false).model;

  expect(some.parts).toMatchObject([{ index: 0, left: 1 }]);
  expect(withLeft({ ...some, exposed: [0] }).parts).toMatchObject([{ index: 0, left: 1 }]);
});

test('taking back the mark of a whole file counts what is left of the diff on screen', () => {
  const some = turnLines(spaced, [{ index: 0, lines: linesFrom([], [6]), quiet: true }], true);
  const whole = turnViewed(some.model, 0).model;

  expect(turnViewed(whole, 0).model.parts).toMatchObject([{ index: 0, left: 1 }]);
  expect(turnViewed({ ...whole, exposed: [0] }, 0).model.parts).toMatchObject([{ left: 3 }]);
});

test('a mark that could finish a file is not covered by one that could not', () => {
  const lines = linesFrom([], [6]);
  const plain = { index: 0, viewed: true, lines };
  const finishing = { ...plain, quiet: true };

  expect(withoutSaved([finishing], [plain])).toEqual([finishing]);
  expect(withoutSaved([plain], [finishing])).toEqual([]);
  expect(withoutSaved([finishing], [{ index: 0, viewed: true }])).toEqual([]);

  const marked = turnLines(spaced, [{ index: 0, lines, quiet: true }], true);

  expect(withFailed(marked.model, marked.marks)).toEqual([finishing]);
});

test('lines count for the diff they were picked in, also when the other one shows by now', () => {
  const lines = linesFrom([], [6, 8]);
  const whole = turnLines(spaced, [{ index: 0, lines }], true);
  const hidden = turnLines(exposed, [{ index: 0, lines, quiet: true }], true);

  expect(whole.model).toMatchObject({ viewed: [], parts: [{ index: 0, left: 0 }] });
  expect(whole.marks).toEqual([{ index: 0, viewed: true, lines }]);
  expect(hidden.model.viewed).toEqual([0]);
});

// The host finds old line 5 and new lines 5 to 7 in the whole diff, and new line 8 only without whitespace.
const changes = { lines: ['a', 'b', 'c', 'd', 'e'], places: [-5, 5, 6, 7, 8], extra: 1, rest: '' };

const readSaved = (marks: readonly (typeof Mark.Type)[]) => {
  const named = marks.map((mark) => ({
    ...mark,
    path: 'one.ts',
    deleted: false,
    changes,
    shown: mark.quiet === true ? quiet.shown : undefined,
  }));

  const [file] = markViewed({ files: [] }, named, { opened: 1, now: 1 }).files;

  return file && readViewed(file, changes);
};

test('taking back a mark leaves the file unfinished in what is saved, as on screen', () => {
  const whole = turnViewed(spaced, 0);
  const brace = turnLines(whole.model, [{ index: 0, lines: linesFrom([], [8]) }], false);
  const again = turnViewed(brace.model, 0);
  const back = turnViewed(again.model, 0);
  const marks = [whole, brace, again, back].flatMap((turned) => turned.marks);

  expect(back.model).toMatchObject({ viewed: [], parts: [{ index: 0, left: 1 }] });
  expect(readSaved(marks)).toMatchObject({ viewed: false, lines: linesFrom([5], [5, 6, 7]) });
});

test('taking back a mark leaves the file unfinished also when only hidden lines are left', () => {
  const lines = linesFrom([], [6, 8]);
  const seen = turnLines(exposed, [{ index: 0, lines }], true);
  const whole = turnViewed({ ...seen.model, exposed: [] }, 0);
  const back = turnViewed(whole.model, 0);
  const marks = [seen, whole, back].flatMap((turned) => turned.marks);

  expect(back.model).toMatchObject({ viewed: [], parts: [{ index: 0, lines, left: 0 }] });
  expect(readSaved(marks)).toMatchObject({ viewed: false, lines });
});
