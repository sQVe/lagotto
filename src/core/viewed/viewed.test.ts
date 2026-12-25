import { expect, test } from 'vitest';

import { printOf } from '../changedLines.ts';
import type { LineRange } from '../lineRanges.ts';
import { markViewed as markAt, placeViewed, readViewed, viewedFormat } from './viewed.ts';
import type { NewMark, ViewedFiles } from './viewed.ts';

const file = { path: 'one.ts', deleted: false };
const one = { lines: ['a', 'b'], places: [-1, 1], rest: 'r' };
const two = { lines: ['c'], places: [1], rest: 'r' };
const saved = { lines: ['a', 'b'], rest: 'r' };
const none: ViewedFiles = { files: [] };

const markViewed = (files: ViewedFiles, marks: readonly NewMark[], opened = 1) =>
  markAt(files, marks, { opened, now: 5 });

const lines = (added: LineRange[], old: LineRange[] = []) => ({ old, new: added });

test('marks a deleted file and a new one at its path, replaces a mark and takes one away', () => {
  const both = markViewed(none, [
    { ...file, viewed: true, changes: one },
    { ...file, deleted: true, viewed: true, changes: two },
  ]);

  expect(both.files.map(({ deleted }) => deleted)).toEqual([false, true]);

  const next = markViewed(both, [
    { ...file, viewed: true, changes: two },
    { ...file, deleted: true, viewed: false, changes: two },
  ]);

  expect(next).toEqual({ files: [{ ...file, lines: ['c'], rest: 'r', opened: 1 }] });
});

test.for([
  [{ lines: ['a', 'b'], rest: 'r' }, true],
  [{ lines: ['a'], rest: 'r' }, false],
  [{ lines: ['a', 'b', 'b'], rest: 'r' }, false],
  [{ lines: ['b', 'a'], rest: 'r' }, false],
  [{ lines: ['a', 'b'], rest: 'other' }, false],
] as const)('a viewed file that now changes %j is still viewed: %s', ([now, still]) => {
  const places = now.lines.map((_, index) => index + 1);
  const { viewed, changed } = readViewed({ ...file, ...saved }, { ...now, places });

  expect({ viewed, changed }).toEqual({ viewed: still, changed: !still });
});

const added = (text: string) => {
  const all = text.split(' ');

  return { lines: all, places: all.map((_, index) => index + 1), rest: 'r' };
};

test('marks some lines, then the rest, and takes some marks away again', () => {
  const changes = added('a b c d');
  const mark = { ...file, changes };
  const part = markViewed(none, [{ ...mark, viewed: true, lines: lines([[2, 3]]) }]);

  expect(part.files[0]?.only).toEqual([[1, 2]]);

  const whole = markViewed(part, [
    {
      ...mark,
      viewed: true,
      lines: lines([
        [1, 1],
        [4, 9],
      ]),
    },
  ]);

  expect(whole.files).toEqual([{ ...file, lines: changes.lines, rest: 'r', opened: 1 }]);

  const less = markViewed(whole, [{ ...mark, viewed: false, lines: lines([[4, 4]]) }]);

  expect(less.files[0]?.only).toEqual([[0, 2]]);
  expect(markViewed(less, [{ ...mark, viewed: false, lines: lines([[1, 3]]) }])).toEqual(none);
});

test('tells a removed line from an added one with the same number', () => {
  const { files } = markViewed(none, [
    { ...file, changes: one, viewed: true, lines: lines([], [[1, 1]]) },
  ]);

  expect(files[0]?.only).toEqual([[0, 0]]);
});

test('keeps the marks of lines that did not change, wherever they are now', () => {
  const { files } = markViewed(none, [{ ...file, changes: added('a b c d'), viewed: true }]);
  const now = { ...added('a x c d'), places: [11, 12, 13, 14] };
  const [known] = files;

  expect(known && readViewed(known, now)).toEqual({
    viewed: false,
    changed: true,
    returned: true,
    lines: lines([
      [11, 11],
      [13, 14],
    ]),
    left: 1,
  });
});

test('a mark made on an older diff takes along what is still the same', () => {
  const before = markViewed(none, [
    { ...file, changes: added('a b c d'), viewed: true, lines: lines([[1, 2]]) },
  ]);

  const after = markViewed(before, [
    { ...file, changes: added('a x c d'), viewed: true, lines: lines([[4, 4]]) },
  ]);

  expect(after.files[0]?.only).toEqual([
    [0, 0],
    [3, 3],
  ]);
});

test('a mark from a window opened earlier keeps what a later one marked', () => {
  const older = { ...file, changes: added('a b c'), viewed: true };
  const newer = { ...file, changes: added('a b new c'), viewed: true };
  const first = markViewed(none, [{ ...newer, lines: lines([[3, 3]]) }], 2);
  const both = markViewed(first, [{ ...older, lines: lines([[1, 1]]) }], 1);

  expect(both.files).toMatchObject([
    {
      lines: newer.changes.lines,
      only: [
        [0, 0],
        [2, 2],
      ],
    },
  ]);

  // The older window never showed the new line, so its mark on the whole file does not cover it.
  const part = markViewed(none, [{ ...newer, lines: lines([[1, 1]]) }], 2);
  const [rest] = markViewed(part, [older], 1).files;

  expect(rest?.only).toEqual([
    [0, 1],
    [3, 3],
  ]);

  const less = markViewed(first, [{ ...older, viewed: false, lines: lines([[1, 3]]) }], 1);

  expect(less.files[0]?.only).toEqual([[2, 2]]);
});

test('taking a mark away in a window opened earlier keeps the lines it does not show', () => {
  const whole = markViewed(none, [{ ...file, changes: added('a b c'), viewed: true }], 2);
  const old = { ...file, changes: added('a b'), viewed: false };
  const [left] = markViewed(whole, [old], 1).files;

  expect(left).toEqual({ ...file, lines: ['a', 'b', 'c'], rest: 'r', opened: 2, only: [[2, 2]] });

  // The window that knows the line can take away all of it.
  expect(markViewed(whole, [{ ...old, changes: added('a b c') }], 2)).toEqual(none);
});

test('a save from an older window does not make the saved lines older', () => {
  const some = markViewed(none, [{ ...file, changes: added('a b c'), viewed: true }], 3);
  const old = { ...file, changes: added('a b'), viewed: true };
  const again = markViewed(markViewed(some, [old], 1), [{ ...old, lines: lines([[1, 1]]) }], 2);

  expect(again).toEqual(some);
});

test('a mark for lines that the diff does not have changes nothing', () => {
  const mark = { ...file, changes: added('a b'), lines: lines([[7, 9]]) };
  const some = markViewed(none, [{ ...mark, lines: lines([[1, 1]]), viewed: true }]);

  expect(markViewed(none, [{ ...mark, viewed: true }])).toEqual(none);
  expect(markViewed(some, [{ ...mark, viewed: true }])).toEqual(some);
  expect(markViewed(some, [{ ...mark, viewed: false }])).toEqual(some);
});

test('viewing a line does not cover a new mode, but viewing all of them does', () => {
  const changes = added('a b');
  const some = markViewed(none, [{ ...file, changes, viewed: true, lines: lines([[1, 1]]) }]);
  const now = { ...file, changes: { ...changes, rest: 'new' }, viewed: true };

  expect(markViewed(some, [{ ...now, lines: lines([[1, 1]]) }]).files[0]?.rest).toBe('r');

  expect(markViewed(some, [{ ...now, lines: lines([[2, 2]]) }]).files[0]).toEqual({
    ...file,
    lines: ['a', 'b'],
    rest: 'new',
    opened: 1,
  });
});

test('the mark of a file that cannot be read can be taken away', () => {
  const some = markViewed(none, [{ ...file, changes: one, viewed: true }]);

  expect(markViewed(some, [{ ...file, changes: undefined, viewed: false }])).toEqual(none);
});

test('a time in the future is a clock that went back, so the mark replaces it', () => {
  const later = markAt(none, [{ ...file, changes: added('a b'), viewed: true }], {
    opened: 9,
    now: 9,
  });

  const [now] = markViewed(later, [{ ...file, changes: added('a c'), viewed: true }], 1).files;

  expect(now).toEqual({ ...file, lines: ['a', 'c'], rest: 'r', opened: 1 });
});

test('a window opened earlier does not cover a new mode or picture', () => {
  const part = markViewed(
    none,
    [{ ...file, changes: { ...one, rest: 'new' }, viewed: true, lines: lines([[1, 1]]) }],
    2,
  );

  const [all] = markViewed(part, [{ ...file, changes: one, viewed: true }], 1).files;

  expect(all && readViewed(all, { ...one, rest: 'new' })).toMatchObject({ viewed: false, left: 0 });

  const picture = { lines: [], places: [], rest: 'new' };
  const seen = markViewed(none, [{ ...file, changes: picture, viewed: true }], 2);

  const old = { ...file, changes: { ...picture, rest: 'old' }, viewed: true };

  expect(markViewed(seen, [old], 1)).toEqual(seen);
});

test('reads back what it writes, whatever the name of the file', () => {
  const written = {
    files: [
      { path: '__proto__', deleted: false, ...saved, only: [[0, 0] as const] },
      { path: 'a "b"\n.ts', deleted: true, ...saved },
    ],
  };

  expect(viewedFormat.parse(viewedFormat.format(written))).toEqual({
    state: 'saved',
    saved: written,
  });
});

const entry = '{"path":"one.ts","deleted":false,"lines":["a","b"],"rest":"r"';

test('reads back the files to review, which the format before does not have', () => {
  const waiting = {
    files: [],
    queue: [
      { ...file, off: true },
      { ...file, deleted: true },
    ],
  };

  const text = viewedFormat.format(waiting);

  expect(viewedFormat.parse(text)).toEqual({ state: 'saved', saved: waiting });

  expect(viewedFormat.parse(text.replace('"version":5', '"version":3'))).toEqual({
    state: 'damaged',
  });
});

const seen = markViewed(none, [{ ...file, changes: added('a b c'), viewed: true }]);
const longer = added('a b c d');

const returned = (files: ViewedFiles) =>
  files.files.map((known) => readViewed(known, longer).returned);

test('a file that changed comes first in Review until the reader puts it back in Files', () => {
  expect(returned(seen)).toEqual([true]);

  const back = placeViewed(seen, [{ ...file, place: 'files', changes: longer }]);

  expect(returned(back)).toEqual([false]);
  expect(viewedFormat.parse(viewedFormat.format(back))).toEqual({ state: 'saved', saved: back });

  const mark = { ...file, changes: longer, viewed: true };

  expect(markViewed(back, [{ ...mark, lines: lines([[4, 4]]) }]).queue).toBeUndefined();

  expect(markViewed(back, [mark]).files).toEqual([
    { ...file, lines: longer.lines, rest: 'r', opened: 1 },
  ]);
});

test('a file that changed waits in Review once some of its lines are marked or not', () => {
  const some = { ...file, changes: longer, lines: lines([[1, 1]]) };

  expect(markViewed(seen, [{ ...some, viewed: true }]).queue).toEqual([file]);
  expect(markViewed(seen, [{ ...some, viewed: false }]).queue).toEqual([file]);

  // It has no viewed lines left.
  const unread = { ...some, viewed: false, lines: lines([[1, 4]]) };

  expect(markViewed(seen, [unread])).toEqual({ files: [], queue: [file] });

  // Nothing changed in this one.
  const same = { ...some, changes: added('a b c'), viewed: false };

  expect(markViewed(seen, [same]).queue).toBeUndefined();
});

test('a file that another window has viewed does not wait for review again', () => {
  const place = { ...file, place: 'review' as const, off: true };

  expect(placeViewed(seen, [{ ...place, changes: added('a b c') }])).toEqual(seen);

  expect(placeViewed(seen, [{ ...place, changes: longer }]).queue).toEqual([
    { ...file, off: true },
  ]);
});

test('reads back the cleared files, which the format before does not have', () => {
  const some = { files: [], cleared: [{ ...file, print: 'p' }] };
  const text = viewedFormat.format(some);

  expect(viewedFormat.parse(text)).toEqual({ state: 'saved', saved: some });

  expect(viewedFormat.parse(text.replace('"version":5', '"version":4'))).toEqual({
    state: 'damaged',
  });
});

test('a file stays cleared until it goes elsewhere or somebody marks it', () => {
  const waiting = placeViewed(none, [{ ...file, place: 'review' }]);
  const clear = { ...file, place: 'cleared' as const, changes: one };
  const cleared = placeViewed(none, [clear]);

  expect(cleared).toEqual({ files: [], cleared: [{ ...file, print: printOf(one) }] });
  expect(placeViewed(cleared, [{ ...file, place: 'files' }])).toEqual(none);
  expect(placeViewed(cleared, [{ ...file, place: 'uncleared' }])).toEqual(none);
  expect(placeViewed(cleared, [{ ...file, place: 'review' }])).toEqual(waiting);

  const part = { ...file, viewed: true, changes: one, lines: lines([[1, 1]]) };

  expect(markViewed(cleared, [part]).cleared).toBeUndefined();
  expect(markViewed(cleared, [{ ...part, deleted: true }]).cleared).toHaveLength(1);
});

test('clearing and undoing leave what another window viewed or put in Review', () => {
  const clear = { ...file, place: 'cleared' as const, changes: added('a b c') };
  const waiting = placeViewed(none, [{ ...file, place: 'review' }]);

  expect(placeViewed(seen, [clear])).toEqual(seen);
  expect(placeViewed(waiting, [clear])).toEqual(waiting);
  expect(placeViewed(waiting, [{ ...clear, waited: true }]).queue).toBeUndefined();
  expect(placeViewed(waiting, [{ ...clear, place: 'uncleared' }])).toEqual(waiting);
});

test('reads version 1', () => {
  expect(viewedFormat.parse('{"version":1,"files":[' + entry + '}]}')).toEqual({
    state: 'saved',
    saved: { files: [{ ...file, ...saved }] },
  });
});

test.for([
  ['{"version":2,"files":[' + entry + '}]}', {}],
  ['{"version":2,"files":[' + entry + ',"only":[[1,1]]}]}', { only: [[1, 1]] }],
  ['{"version":3,"files":[' + entry + ',"extra":1}]}', { extra: 1 }],
] as const)('reads %s', ([text, more]) => {
  expect(viewedFormat.parse(text)).toEqual({
    state: 'saved',
    saved: { files: [{ ...file, ...saved, ...more }] },
  });
});

test.for([
  ['', 'damaged'],
  ['{"version":2,"files":[{"path":"one.ts"', 'damaged'],
  ['{"version":2,"files":[{"path":"one.ts","deleted":false,"lines":["a"]}]}', 'damaged'],
  ['{"version":1,"files":[' + entry + ',"only":[[1,1]]}]}', 'damaged'],
  ['{"version":2,"files":[' + entry + ',"only":[[-1,1]]}]}', 'damaged'],
  ['{"version":2,"files":[' + entry + ',"only":[[0,2]]}]}', 'damaged'],
  ['{"version":2,"files":[' + entry + ',"only":[[1,0]]}]}', 'damaged'],
  ['{"version":2,"files":[' + entry + ',"only":[[1,1],[0,0]]}]}', 'damaged'],
  ['{"version":2,"files":[],"more":1}', 'damaged'],
  ['{"version":0,"files":[]}', 'retired'],
  ['{"version":2,"files":[' + entry + ',"extra":1}]}', 'damaged'],
  ['{"version":3,"files":[' + entry + ',"extra":3}]}', 'damaged'],
  ['{"version":6,"files":[]}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(viewedFormat.parse(text)).toEqual({ state });
});

// Lines 1 to 4 change in the whole diff. Without whitespace changes, 1 and 5 do.
const wrapped = { ...added('if a b end }'), extra: 1 };

const shown = lines([
  [1, 1],
  [5, 5],
]);

test('the lines on screen finish a file while whitespace changes are hidden', () => {
  const mark = { ...file, changes: wrapped, viewed: true };
  const some = markViewed(none, [{ ...mark, shown, lines: lines([[1, 1]]) }]);
  const [part] = some.files;

  expect(part && readViewed(part, wrapped)).toEqual({
    viewed: false,
    changed: false,
    returned: false,
    lines: lines([[1, 1]]),
    left: 3,
  });

  const [whole] = markViewed(some, [{ ...mark, shown, lines: lines([[5, 5]]) }]).files;

  expect(whole && readViewed(whole, wrapped)).toMatchObject({ viewed: true });

  // Only the whitespace of a line that nobody saw changed since.
  expect(whole && readViewed(whole, { ...wrapped, ...added('if a c end }') })).toMatchObject({
    viewed: false,
    changed: true,
    left: 1,
  });
});

test('all lines of the whole diff finish a file, also when the other diff shows one more', () => {
  const mark = { ...file, changes: wrapped, viewed: true, lines: lines([[1, 4]]) };
  const [whole] = markViewed(none, [mark]).files;

  expect(whole && readViewed(whole, wrapped)).toMatchObject({ viewed: true });
});

test('keeps a mark on a line that only one of the two diffs shows as changed', () => {
  const mark = { ...file, changes: wrapped, viewed: true, shown, lines: lines([[5, 5]]) };
  const [part] = markViewed(none, [mark]).files;

  expect(part && readViewed(part, wrapped)).toMatchObject({ lines: lines([[5, 5]]), left: 4 });

  expect(part && readViewed(part, added('if a b end'))).toMatchObject({
    changed: false,
    lines: lines([]),
  });
});

test('a whole mark of the format before still counts with a line that only one diff shows', () => {
  const [known] = markViewed(none, [{ ...file, changes: added('if a b end'), viewed: true }]).files;

  expect(known && readViewed(known, wrapped)).toMatchObject({ viewed: true, changed: false });
});

test('a window opened earlier does not finish a later diff with what it hides', () => {
  const later = { ...file, changes: { ...wrapped, ...added('if a b new }') }, viewed: true };
  const first = markViewed(none, [{ ...later, lines: lines([[5, 5]]) }], 2);
  const old = { ...file, changes: wrapped, viewed: true, shown, lines: shown };
  const [both] = markViewed(first, [old], 1).files;

  expect(both?.only).toEqual([
    [0, 0],
    [4, 4],
  ]);
});

test('a window opened earlier takes the mark away from a line that only one diff shows', () => {
  const mark = { ...file, changes: wrapped, viewed: true };
  const later = markViewed(none, [mark], 2);
  const old = { ...mark, viewed: false, shown, lines: lines([[5, 5]]) };
  const [part] = markViewed(later, [old], 1).files;

  expect(part?.only).toEqual([[0, 3]]);
});

test('the viewed lines are in order, also when only one diff shows some of them', () => {
  const changes = {
    ...added('a b }'),
    places: [-7, -2, 1, 6, 3],
    lines: ['x', 'y', 'a', 'b', '}'],
    extra: 1,
  };

  const [part] = markViewed(none, [
    { ...file, changes, viewed: true, shown, lines: { old: [[1, 9]], new: [[2, 9]] } },
  ]).files;

  expect(part && readViewed(part, changes).lines).toEqual({
    old: [
      [2, 2],
      [7, 7],
    ],
    new: [
      [3, 3],
      [6, 6],
    ],
  });
});

test('taking one line off a whole mark of the format before keeps a line that only one diff shows', () => {
  const known = markViewed(none, [{ ...file, changes: added('if a b end'), viewed: true }]);
  const mark = { ...file, changes: wrapped, viewed: false, shown, lines: lines([[2, 2]]) };
  const [part] = markViewed(known, [mark]).files;

  expect(part && readViewed(part, wrapped)).toMatchObject({
    lines: lines([
      [1, 1],
      [3, 5],
    ]),
    left: 1,
  });
});

test('a window opened earlier keeps a line that only a later diff shows', () => {
  const edited = { ...wrapped, lines: [...wrapped.lines.slice(0, 4), 'edited'] };
  const later = markViewed(none, [{ ...file, changes: edited, viewed: true }], 2);
  const mark = { ...file, changes: wrapped, viewed: false, shown, lines: lines([[1, 1]]) };
  const [part] = markViewed(later, [mark], 1).files;

  expect(part && readViewed(part, edited)).toMatchObject({ lines: lines([[2, 5]]), left: 1 });
});

test('a window opened earlier leaves a line unviewed that only one diff shows', () => {
  const mark = { ...file, changes: wrapped, shown };
  const whole = markViewed(none, [{ ...mark, viewed: true }], 2);
  const taken = markViewed(whole, [{ ...mark, viewed: false, lines: lines([[5, 5]]) }], 2);
  const [part] = markViewed(taken, [{ ...mark, viewed: true, lines: lines([[1, 1]]) }], 1).files;

  expect(part?.only).toEqual([[0, 3]]);
});
