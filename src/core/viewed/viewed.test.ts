import { Struct } from 'effect';
import { expect, test } from 'vitest';

import { printOf } from '../changedLines.ts';
import type { LineRange } from '../lineRanges.ts';
import { isEditedSince } from './queue.ts';
import {
  chooseBase,
  followRenames,
  markViewed as markAt,
  placeViewed,
  readViewed,
  viewedFormat,
} from './viewed.ts';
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

  expect(viewedFormat.parse(text.replace('"version":7', '"version":3'))).toEqual({
    state: 'damaged',
  });
});

const seen = markViewed(none, [{ ...file, changes: added('a b c'), viewed: true }]);
const longer = added('a b c d');

const returned = (files: ViewedFiles) =>
  files.files.map((known) => readViewed(known, longer).returned);

test('a file that changed comes first in the queue until the reader puts it back in Files', () => {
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

test('a file that changed waits in the queue once some of its lines are marked or not', () => {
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

  expect(viewedFormat.parse(text.replace('"version":7', '"version":4'))).toEqual({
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

test('clearing and undoing leave what another window viewed or put in the queue', () => {
  const clear = { ...file, place: 'cleared' as const, changes: added('a b c') };
  const waiting = placeViewed(none, [{ ...file, place: 'review' }]);

  expect(placeViewed(seen, [clear])).toEqual(seen);
  expect(placeViewed(waiting, [clear])).toEqual(waiting);
  expect(placeViewed(waiting, [{ ...clear, waited: true }]).queue).toBeUndefined();
  expect(placeViewed(waiting, [{ ...clear, place: 'uncleared' }])).toEqual(waiting);
});

/** One file, as it differs from two bases. A parent branch made the first two lines. */
const wide = {
  ...added('a b c d'),
  nexts: [1, 2, 3, 4],
  rest: 'plain',
  isPlain: true,
  content: 'x',
};

const narrow = { ...wide, lines: ['c', 'd'], places: [3, 4], nexts: [3, 4] };
const viewedAs = { ...file, viewed: true };

const readOnly = ({ files }: ViewedFiles, now: Parameters<typeof readViewed>[1]) =>
  files.map((known) => {
    const { viewed, changed, returned: isReturned, left } = readViewed(known, now);

    return { viewed, changed, isReturned, left };
  });

const quiet = { changed: false, isReturned: false };

test('a file stays viewed when only what it is compared with changed', () => {
  const read = markViewed(none, [{ ...viewedAs, changes: wide }]);

  expect(readOnly(read, narrow)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(readOnly(read, wide)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(viewedFormat.parse(viewedFormat.format(read))).toEqual({ state: 'saved', saved: read });
});

test('a file that differs more from another base is viewed in part, and does not wait', () => {
  const read = markViewed(none, [{ ...viewedAs, changes: narrow }]);

  expect(readOnly(read, wide)).toEqual([{ ...quiet, viewed: false, left: 2 }]);

  const more = markViewed(read, [{ ...viewedAs, changes: wide, lines: lines([[1, 1]]) }]);

  expect(more.queue).toBeUndefined();
  expect(readOnly(more, wide)).toEqual([{ ...quiet, viewed: false, left: 1 }]);
});

test('an edit at the same time as another base still counts', () => {
  const read = markViewed(none, [{ ...viewedAs, changes: wide }]);
  const edited = { ...narrow, content: 'y' };
  const strict = { viewed: false, changed: true, isReturned: true, left: 0 };

  expect(readOnly(read, edited)).toEqual([strict]);

  // An older mark does not say what the file held.
  const older = { files: read.files.map((known) => Struct.omit(known, ['read'])) };

  expect(readOnly(older, narrow)).toEqual([strict]);
});

test('a rename or a mode that nobody saw keeps a file from being viewed', () => {
  const read = markViewed(none, [{ ...viewedAs, changes: narrow }]);
  const renamed = { ...narrow, rest: 'renamed', isPlain: false };

  expect(readOnly(read, renamed)).toMatchObject([{ viewed: false, changed: true }]);
});

test('a part of a file that is all another base shows makes it viewed there', () => {
  const some = markViewed(none, [{ ...viewedAs, changes: wide, lines: lines([[2, 4]]) }]);

  expect(readOnly(some, narrow)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(readOnly(some, wide)).toEqual([{ ...quiet, viewed: false, left: 1 }]);
});

test('marks against one base stay when lines are marked against another one', () => {
  const some = markViewed(none, [{ ...viewedAs, changes: wide, lines: lines([[1, 2]]) }]);
  const all = markViewed(some, [{ ...viewedAs, changes: narrow }]);

  expect(readOnly(all, wide)).toEqual([{ ...quiet, viewed: true, left: 0 }]);

  const less = markViewed(all, [
    { ...viewedAs, viewed: false, changes: narrow, lines: lines([[3, 3]]) },
  ]);

  expect(readOnly(less, wide)).toEqual([{ ...quiet, viewed: false, left: 1 }]);
});

test('a line that nobody saw is not viewed because another one has the same text', () => {
  const here = { ...wide, lines: ['a', 'v'], places: [2, 3], nexts: [2, 3] };
  const there = { ...wide, lines: ['v'], places: [9], nexts: [9] };
  const read = markViewed(none, [{ ...viewedAs, changes: here }]);

  expect(readOnly(read, there)).toEqual([{ ...quiet, viewed: false, left: 1 }]);

  const gone = { ...wide, lines: ['a', 'v'], places: [2, -7], nexts: [2, 7] };
  const goneThere = { ...wide, lines: ['v'], places: [-9], nexts: [9] };
  const removed = markViewed(none, [{ ...viewedAs, changes: gone }]);

  expect(readOnly(removed, goneThere)).toEqual([{ ...quiet, viewed: false, left: 1 }]);
  expect(readOnly(removed, { ...goneThere, nexts: [7] })).toMatchObject([{ viewed: true }]);
});

test('knows which of more equal lines that were removed in one place are viewed', () => {
  const block = {
    ...wide,
    lines: ['a', 'v', 'b', 'v', 'c'],
    places: [-1, -2, -3, -4, -5],
    nexts: [1, 1, 1, 1, 1],
  };

  const mark = (old: LineRange[], viewed = true) => ({
    ...file,
    viewed,
    changes: block,
    lines: lines([], old),
  });

  const some = markViewed(none, [mark([[1, 3]])]);

  expect(readViewed(some.files[0]!, block).lines).toEqual(lines([], [[1, 3]]));

  const all = markViewed(some, [mark([[4, 5]])]);

  expect(readOnly(all, block)).toEqual([{ ...quiet, viewed: true, left: 0 }]);

  const less = markViewed(all, [mark([[2, 2]], false)]);

  expect(readOnly(less, block)).toEqual([{ ...quiet, viewed: false, left: 1 }]);

  // Another base can have removed any of them.
  const rest = { ...block, lines: ['b', 'v'], places: [-1, -2], nexts: [1, 1] };

  expect(readOnly(all, rest)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(readOnly(less, rest)).toEqual([{ ...quiet, viewed: false, left: 1 }]);

  // Marks against the other base do not cost any here.
  const again = markViewed(all, [{ ...viewedAs, changes: rest }]);

  expect(readOnly(again, block)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
});

test('a line that was only on screen as unchanged is not viewed where it is a change', () => {
  const both = { ...wide, extra: 1 };
  const last = { ...wide, lines: ['d'], places: [4], nexts: [4] };
  const whole = markViewed(none, [{ ...viewedAs, changes: both }]);

  expect(readOnly(whole, both)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(readOnly(whole, last)).toEqual([{ ...quiet, viewed: false, left: 1 }]);
  expect(viewedFormat.parse(viewedFormat.format(whole))).toEqual({ state: 'saved', saved: whole });

  const some = markViewed(none, [{ ...viewedAs, changes: both, lines: lines([[2, 4]]) }]);

  expect(readViewed(some.files[0]!, both).lines).toEqual(lines([[2, 4]]));

  // With whitespace changes hidden it is on screen as a change.
  const shown = lines([[1, 4]]);
  const hiding = markViewed(none, [{ ...viewedAs, changes: both, shown }]);

  expect(readOnly(hiding, last)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
});

test('hiding whitespace changes does not make a line seen that the mark is not about', () => {
  const both = { ...wide, extra: 1 };
  const last = { ...wide, lines: ['d'], places: [4], nexts: [4] };
  const shown = lines([[1, 4]]);
  const whole = markViewed(none, [{ ...viewedAs, changes: both }]);

  const less = markViewed(whole, [
    { ...viewedAs, viewed: false, changes: both, shown, lines: lines([[1, 1]]) },
  ]);

  expect(readOnly(less, last)).toEqual([{ ...quiet, viewed: false, left: 1 }]);

  const more = markViewed(less, [{ ...viewedAs, changes: both, shown, lines: lines([[4, 4]]) }]);

  expect(readOnly(more, last)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
});

const removing = (texts: string[]) => ({
  ...wide,
  lines: texts,
  places: texts.map((_, index) => -1 - index),
  nexts: texts.map(() => 1),
});

test('one of more equal removed lines only counts where the same lines were removed', () => {
  const some = markViewed(none, [
    { ...viewedAs, changes: removing(['a', 'v', 'b', 'v']), lines: lines([], [[3, 4]]) },
  ]);

  const { lines: still } = readViewed(some.files[0]!, removing(['b', 'v', 'c', 'v']));

  expect(still).toEqual(lines([], [[1, 1]]));
});

test('marking and unmarking a line against one base keeps what was viewed against another', () => {
  const other = { ...wide, lines: ['e'], places: [9], nexts: [9] };
  const line = { ...viewedAs, changes: other, lines: lines([[9, 9]]) };
  const all = markViewed(none, [{ ...viewedAs, changes: wide }]);
  const less = markViewed(markViewed(all, [line]), [{ ...line, viewed: false }]);

  expect(readOnly(less, wide)).toMatchObject([{ left: 0 }]);
});

test('a mark on one line leaves what the diff cannot tell about the others', () => {
  const brace = { ...wide, lines: ['a', 'v'], places: [-1, -5], nexts: [1, 4] };
  const braces = { ...wide, lines: ['a', 'v', 'v'], places: [-1, -5, -6], nexts: [1, 4, 4] };
  const read = markViewed(none, [{ ...viewedAs, changes: brace }]);
  const mark = { ...viewedAs, changes: braces };
  const first = markViewed(read, [{ ...mark, lines: lines([], [[1, 1]]) }]);

  expect(readOnly(first, brace)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(readOnly(first, braces)).toEqual([{ ...quiet, viewed: false, left: 2 }]);

  const last = markViewed(first, [{ ...mark, lines: lines([], [[6, 6]]) }]);

  expect(readOnly(last, brace)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(readOnly(last, braces)).toEqual([{ ...quiet, viewed: false, left: 1 }]);

  const less = markViewed(last, [{ ...mark, viewed: false, lines: lines([], [[6, 6]]) }]);

  expect(readOnly(less, brace)).toMatchObject([{ viewed: false }]);
});

test('a mark on one line leaves another one that was on screen as unchanged', () => {
  const spaces = { ...wide, extra: 1 };
  const read = markViewed(none, [{ ...viewedAs, changes: spaces }]);
  const some = markViewed(read, [{ ...viewedAs, changes: wide, lines: lines([[1, 1]]) }]);

  expect(readOnly(some, spaces)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
  expect(readOnly(some, wide)).toEqual([{ ...quiet, viewed: false, left: 1 }]);

  const all = markViewed(some, [{ ...viewedAs, changes: wide, lines: lines([[4, 4]]) }]);

  expect(readOnly(all, wide)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
});

test('an older window that marks nothing new keeps the lines of the later version', () => {
  const older = { ...wide, content: 'w' };
  const read = markViewed(none, [{ ...viewedAs, changes: wide }], 2);
  const again = markViewed(read, [{ ...viewedAs, changes: older }], 1);

  expect(readOnly(again, narrow)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
});

test('counts equal lines that were removed in one place', () => {
  const once = { ...wide, lines: ['v', 'a'], places: [-1, 1], nexts: [1, 1] };
  const twice = { ...wide, lines: ['v', 'v'], places: [-1, -2], nexts: [1, 1] };
  const read = markViewed(none, [{ ...viewedAs, changes: once }]);

  expect(readOnly(read, twice)).toEqual([{ ...quiet, viewed: false, left: 2 }]);
});

test('a whole file is not viewed against a base that shows the same text elsewhere', () => {
  const here = { ...wide, lines: ['v'], places: [3], nexts: [3] };
  const there = { ...here, places: [9], nexts: [9] };
  const read = markViewed(none, [{ ...viewedAs, changes: here }]);

  expect(readOnly(read, there)).toEqual([{ ...quiet, viewed: false, left: 1 }]);
});

test('an older window marks and unmarks its own lines while the file is the same', () => {
  const older = { ...wide, lines: ['v', 'x'], places: [3, 11], nexts: [3, 11] };
  const newer = { ...wide, lines: ['v', 'x'], places: [9, 11], nexts: [9, 11] };
  const all = { ...wide, lines: ['v', 'v', 'x'], places: [3, 9, 11], nexts: [3, 9, 11] };

  const some = markViewed(none, [{ ...viewedAs, changes: newer, lines: lines([[11, 11]]) }], 2);

  const both = markViewed(some, [{ ...viewedAs, changes: older, lines: lines([[3, 3]]) }], 1);

  expect(readOnly(both, newer)).toMatchObject([{ viewed: false, left: 1 }]);
  expect(readOnly(both, all)).toMatchObject([{ viewed: false, left: 1 }]);

  const read = markViewed(none, [{ ...viewedAs, changes: all }], 1);
  const again = markViewed(read, [{ ...viewedAs, changes: older }], 2);

  const less = markViewed(
    again,
    [{ ...viewedAs, viewed: false, changes: all, lines: lines([[9, 9]]) }],
    1,
  );

  expect(readOnly(less, all)).toMatchObject([{ viewed: false, left: 1 }]);
});

test('finishing a file with whitespace changes hidden covers them against any base', () => {
  const shown = lines([[3, 4]]);
  const read = markViewed(none, [{ ...viewedAs, changes: wide, lines: shown, shown }]);

  expect(readOnly(read, { ...wide, rest: 'other' })).toMatchObject([{ viewed: true, left: 0 }]);
});

test('a mode that nobody took in keeps a file from being viewed, against any base', () => {
  const mode = { ...wide, rest: 'mode', isPlain: false };
  const some = markViewed(none, [{ ...viewedAs, changes: mode, lines: lines([[1, 1]]) }], 2);
  const all = markViewed(some, [{ ...viewedAs, changes: wide }], 1);

  expect(readOnly(all, mode)).toMatchObject([{ viewed: false, left: 0 }]);

  expect(readOnly(all, { ...narrow, rest: 'mode', isPlain: false })).toMatchObject([
    { viewed: false, left: 0 },
  ]);
});

test('taking away the mark of a line that only one diff shows lasts', () => {
  const both = { ...wide, extra: 1 };
  const all = markViewed(none, [{ ...viewedAs, changes: both }]);

  const less = markViewed(all, [
    { ...viewedAs, viewed: false, changes: both, lines: lines([[4, 4]]) },
  ]);

  const other = { ...both, lines: ['c', 'd'], places: [3, 4], nexts: [3, 4] };

  expect(readOnly(less, both)).toMatchObject([{ viewed: false, left: 0 }]);
  expect(readOnly(less, other)).toMatchObject([{ viewed: false, left: 0 }]);
});

test('lines marked after an edit count against another base too', () => {
  const before = { ...wide, lines: ['a', 'b', 'c', 'e'], content: 'w' };
  const some = markViewed(none, [{ ...viewedAs, changes: before, lines: lines([[3, 3]]) }]);
  const more = markViewed(some, [{ ...viewedAs, changes: wide, lines: lines([[4, 4]]) }]);

  expect(readOnly(more, narrow)).toEqual([{ ...quiet, viewed: true, left: 0 }]);
});

test('a cleared file stays cleared when only what it is compared with changed', () => {
  const [cleared] = placeViewed(none, [{ ...file, place: 'cleared', changes: wide }]).cleared ?? [];

  const edited = [narrow, { ...narrow, content: 'y' }].map(
    (now) => cleared && isEditedSince(cleared, now),
  );

  const renamed = { ...narrow, rest: 'renamed', isPlain: false };

  expect(edited).toEqual([false, true]);
  expect(cleared && isEditedSince(cleared, renamed)).toBe(true);
});

const commit = 'c'.repeat(40);

test('keeps the chosen base with the marks, until another choice', () => {
  const base = { name: 'parent', commit };
  const chosen = chooseBase(markViewed(none, [{ ...viewedAs, changes: wide }]), base);

  expect(viewedFormat.parse(viewedFormat.format(chosen))).toEqual({
    state: 'saved',
    saved: chosen,
  });

  const more = placeViewed(markViewed(chosen, [{ ...viewedAs, viewed: false, changes: wide }]), [
    { ...file, place: 'review' },
  ]);

  expect(more).toEqual({ files: [], base, queue: [file] });
  expect(chooseBase(more, undefined)).toEqual({ files: [], queue: [file] });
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
  ['{"version":5,"files":[' + entry + ',"read":{}}]}', 'damaged'],
  ['{"version":6,"files":[],"base":{"name":"a","commit":"' + commit + '"}}', 'damaged'],
  ['{"version":7,"files":[],"base":{"name":"a","commit":"--all"}}', 'damaged'],
  ['{"version":8,"files":[]}', 'newer'],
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

const at = (path: string) => ({ path, deleted: false });

test('marks, the queue and cleared files follow a rename, but not over what the new name has', () => {
  const before: ViewedFiles = {
    files: [
      { ...at('viewed'), ...saved },
      { ...at('begun'), ...saved, rest: 'old' },
    ],
    queue: [at('waiting'), at('other')],
    cleared: [{ ...at('cleared'), print: 'p' }],
  };

  const renamed = ['viewed', 'waiting', 'cleared'].map((from) => ({ from, path: from + '2' }));
  const next = followRenames(before, [...renamed, { from: 'begun', path: 'other' }]);

  expect(next.files.map(({ path }) => path)).toEqual(['viewed2', 'begun']);
  expect(next.queue).toEqual([at('waiting2'), at('other')]);
  expect(next.cleared).toEqual([{ ...at('cleared2'), print: 'p' }]);
});

test('a window opened before a file got its old name back leaves later marks there', () => {
  const before: ViewedFiles = { files: [{ ...at('one.ts'), ...saved, opened: 5 }] };
  const renamed = [{ from: 'one.ts', path: 'two.ts' }];

  expect(followRenames(before, renamed, { opened: 4, now: 9 })).toEqual(before);
  expect(followRenames(before, renamed, { opened: 5, now: 9 }).files[0]?.path).toBe('two.ts');
  // The clock went back since.
  expect(followRenames(before, renamed, { opened: 3, now: 4 }).files[0]?.path).toBe('two.ts');
});

test('the mark of a deleted file does not follow a rename', () => {
  const gone: ViewedFiles = { files: [{ path: 'one.ts', deleted: true, ...saved }] };

  expect(followRenames(gone, [{ from: 'one.ts', path: 'two.ts' }])).toEqual(gone);
});

test('sorting in another window leaves a missing neighbour cleared and a new file in place', () => {
  const apple = { path: 'apple', deleted: false };
  const berry = { path: 'berry', deleted: false };
  const cherry = { path: 'cherry', deleted: false, off: true };
  const date = { path: 'date', deleted: false };

  const before = {
    files: [],
    queue: [apple, berry, cherry, date],
    cleared: [{ ...file, print: 'p' }],
  };

  const sorted = placeViewed(before, [
    { ...apple, place: 'review' },
    { ...file, place: 'review', following: true },
    { ...cherry, place: 'review', following: true, off: false },
  ]);

  expect(sorted).toEqual({ ...before, queue: [berry, apple, cherry, date] });
});

test('sorting before a file that changed after review saves its place until it is put back', () => {
  const apple = { path: 'apple', deleted: false };

  const places = [
    { ...apple, place: 'review' },
    { ...file, place: 'review', following: true, changes: longer },
  ] as const;

  expect(placeViewed(seen, places).queue).toEqual([apple, file]);

  const removed = placeViewed(seen, [{ ...file, place: 'files', changes: longer }]);

  expect(placeViewed(removed, places).queue).toEqual([apple]);
});
