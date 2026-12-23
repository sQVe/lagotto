import { expect, test } from 'vitest';

import type { LineRange } from '../lineRanges.ts';
import { markViewed as markAt, readViewed, viewedFormat } from './viewed.ts';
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

test('reads version 1', () => {
  expect(viewedFormat.parse('{"version":1,"files":[' + entry + '}]}')).toEqual({
    state: 'saved',
    saved: { files: [{ ...file, ...saved }] },
  });
});

test.for([
  ['{"version":2,"files":[' + entry + '}]}', {}],
  ['{"version":2,"files":[' + entry + ',"only":[[1,1]]}]}', { only: [[1, 1]] }],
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
  ['{"version":3,"files":[]}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(viewedFormat.parse(text)).toEqual({ state });
});
