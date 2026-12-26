import { expect, test } from 'vitest';

import {
  chooseComment,
  chosenComment,
  closedBeside,
  goBack,
  hasLeft,
  leaveDiff,
  listComments,
  moveBeside,
  placeBehind,
  returnToPlace,
  setShare,
  shareOf,
  showBeside,
  showLine,
  spotOf,
  stepBehind,
  turnShare,
  undoStep,
} from './beside.ts';

const comments = { kind: 'comments', at: undefined } as const;
const alone = (path: string) => ({ kind: 'unchanged', path }) as const;
const file = (index: number) => ({ kind: 'file', index }) as const;

const comment = (id: string, index: number, line: number) => ({
  kind: 'lines' as const,
  id,
  index,
  text: id,
  lines: { old: [], new: [[line, line] as const] },
  under: 'new' as const,
});

test('what opens first has nothing behind it', () => {
  expect(showBeside(closedBeside, file(3))).toMatchObject({ open: true, place: file(3), back: [] });
});

test('going back shows what was there before, one thing at a time', () => {
  const opened = [file(1), comments, file(2)].reduce(showBeside, closedBeside);

  expect(goBack(opened)).toMatchObject({ place: comments, back: [file(1)] });
  expect(goBack(goBack(opened))).toMatchObject({ place: file(1), back: [] });
});

test('opening what already shows changes nothing', () => {
  const opened = showBeside(closedBeside, file(1));

  expect(showBeside(opened, file(1))).toBe(opened);
});

test('a hidden area opens again with what it had', () => {
  const opened = [file(1), file(2)].reduce(showBeside, closedBeside);
  const hidden = { ...opened, open: false };

  expect(showBeside(hidden, hidden.place)).toMatchObject({
    open: true,
    place: file(2),
    back: [file(1)],
  });
});

test('something else in a hidden area starts without what it had', () => {
  const opened = [file(1), comments].reduce(showBeside, closedBeside);
  const fresh = showBeside({ ...opened, open: false }, file(2));

  expect(fresh).toMatchObject({ open: true, place: file(2), back: [] });
  expect(showBeside(fresh, comments)).toMatchObject({ place: comments, back: [file(2)] });
});

test('the steps of the diff stay when something else opens in a hidden area', () => {
  const moved = leaveDiff([file(1), comments].reduce(showBeside, closedBeside), 4, 'a');
  const fresh = showBeside({ ...moved, open: false }, file(2));

  expect(placeBehind(fresh)).toBeUndefined();
  expect(stepBehind(fresh)).toMatchObject({ index: 4 });
  expect(undoStep(fresh)).toMatchObject({ place: file(2), back: [] });

  // The reader may have moved the diff since, so the same comment is a step of its own.
  expect(hasLeft(fresh, 'a')).toBe(false);
});

test('comments follow the order of the files and their lines', () => {
  const all = [comment('gone', -1, 1), comment('b', 0, 9), comment('a', 0, 2), comment('c', 1, 1)];

  const ids = listComments(all, [1, 0]).map(({ id }) => id);

  expect(ids).toEqual(['c', 'a', 'b', 'gone']);
});

const onFile = (id: string, index: number) => ({ kind: 'file' as const, id, index, text: id });

test('the review comes before its files, and a file before its lines', () => {
  const onReview = { kind: 'review' as const, id: 'review', text: 'Good split.' };
  const all = [onFile('gone', -1), comment('line', 0, 1), onFile('whole', 0), onReview];

  const ids = listComments(all, [0]).map(({ id }) => id);

  expect(ids).toEqual(['review', 'whole', 'line', 'gone']);
});

test('the first comment is chosen until the reader chooses one', () => {
  const listed = [comment('a', 0, 1), comment('b', 0, 2)];
  const opened = showBeside(closedBeside, comments);

  expect(chosenComment(opened, listed)?.id).toBe('a');
  expect(chosenComment(chooseComment(opened, 'b'), listed)?.id).toBe('b');
  expect(chosenComment(chooseComment(opened, 'deleted'), listed)?.id).toBe('a');
});

test.each([
  [[[3, 9]], 3],
  [[[1, 94]], 74],
  [
    [
      [5, 5],
      [300, 301],
    ],
    281,
  ],
] as const)('goes to where a comment on %j is in view', (ranges, line) => {
  const about = { ...comment('a', 0, 1), lines: { old: [], new: ranges } };

  expect(spotOf(about)).toEqual({ side: 'right', line });
});

test('a step in the diff is one step back, and leaves the area as it is', () => {
  const opened = leaveDiff([file(1), comments].reduce(showBeside, closedBeside), 4, 'a');

  expect(hasLeft(opened, 'a')).toBe(true);
  expect(hasLeft(opened, 'b')).toBe(false);
  expect(undoStep(opened)).toMatchObject({ place: comments, back: [file(1)] });
  expect(moveBeside(opened, (index) => index, [])).toMatchObject({ back: [file(1)] });
});

test('the arrow goes to what the area had before, also after a step in the diff', () => {
  const opened = leaveDiff([comments, file(1)].reduce(showBeside, closedBeside), 4, 'a');

  expect(placeBehind(opened)).toEqual(comments);

  expect(returnToPlace(opened)).toMatchObject({
    place: comments,
    back: [{ kind: 'diff', index: 4 }],
  });

  expect(placeBehind(leaveDiff(showBeside(closedBeside, comments), 4, 'a'))).toBeUndefined();
});

test('a list and a file each keep their own width', () => {
  const list = showBeside(closedBeside, comments);
  const wider = setShare(list, 5);
  const opened = showBeside(wider, file(1));

  expect(shareOf(opened)).toBe(1);
  expect(shareOf(turnShare(opened))).toBe(2);
  expect(shareOf(goBack(opened))).toBe(5);
});

test('a load moves the files to their new numbers', () => {
  const opened = [file(1), file(2)].reduce(showBeside, closedBeside);

  expect(moveBeside(opened, (index) => index + 5, [])).toMatchObject({
    open: true,
    place: file(7),
    back: [file(6)],
  });
});

test('the area closes when a load takes its file away', () => {
  const opened = showBeside(closedBeside, file(1));

  const gone = moveBeside(opened, () => undefined, []);

  expect(gone).toMatchObject({ open: false, place: comments });
  expect(showBeside(gone, file(2))).toMatchObject({ open: true, back: [] });
});

test('a file that was left alone becomes a changed one when a newer version changes it', () => {
  const opened = [alone('a.ts'), alone('b.ts')].reduce(showBeside, closedBeside);

  expect(opened.back).toEqual([alone('a.ts')]);

  expect(moveBeside(opened, (index) => index, ['c.ts', 'b.ts'])).toMatchObject({
    open: true,
    place: file(1),
    back: [alone('a.ts')],
  });
});

test('the arrow leaves the steps of the diff to undo', () => {
  const opened = [file(1), comments].reduce(showBeside, closedBeside);
  const moved = leaveDiff(leaveDiff(opened, 0, 'a'), 1, 'b');
  const returned = returnToPlace(moved);

  expect(returned).toMatchObject({ place: file(1), back: [{ index: 0 }, { index: 1 }] });
  expect(undoStep(returned)).toMatchObject({ place: file(1), back: [{ index: 0 }] });
});

test('the file goes between half and a third of the room', () => {
  const opened = showBeside(closedBeside, file(1));

  expect(shareOf(opened)).toBe(1);
  expect(shareOf(turnShare(opened))).toBe(2);
  expect(shareOf(turnShare(turnShare(opened)))).toBe(1);
});

test('a file opens at a line of it, which going anywhere else forgets', () => {
  const place = { path: 'a.ts', line: 8, start: 4, end: 7, excerpt: ['', 'run', ''] } as const;
  const opened = showLine(showBeside(closedBeside, { kind: 'names', by: 'name 0' }), place);

  expect(opened).toMatchObject({ act: 'line', place: alone('a.ts'), named: { line: 8 } });
  expect(goBack(opened)).toMatchObject({ place: { kind: 'names' }, named: undefined });
  expect(showBeside(opened, comments).named).toBeUndefined();
});
