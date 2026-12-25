import { expect, test } from 'vitest';

import { fileAfter, findTarget, ownSlot, shiftOf } from './dropPlace.ts';

const row = (path: string) => ({
  path,
  section: path.slice(0, path.indexOf('/')),
  isHeading: path.endsWith('/'),
});

const paths = ['Review/', 'Review/a', 'Review/b', 'Files/', 'Files/c', 'Files/d', 'Done/'];
const rows = paths.map(row);

const shifts = (gone: number | undefined, open: number | undefined) => {
  const dragged = { rows, gone, sorted: 'Review' };

  return rows.map((_row, place) => shiftOf(dragged, open, place));
};

test('a file from Files opens a place in Review, and closes its own', () => {
  const dragged = { rows, gone: 5, sorted: 'Review' };
  const target = findTarget(dragged, 1.8, undefined);

  expect(target).toEqual({ section: 'Review', slot: 1 });
  // What the row of the file itself does cannot be seen.
  const others = shifts(5, target?.slot).toSpliced(5, 1);

  expect(others).toEqual([0, 0, 1, 1, 1, 0]);
  expect(target && fileAfter(dragged, target)).toBe('Review/b');
});

test('a file moves down in Review, and the ones that it passes move up', () => {
  const dragged = { rows, gone: 1, sorted: 'Review' };
  const target = findTarget(dragged, 2.1, 0);

  expect(target).toEqual({ section: 'Review', slot: 1 });
  expect(shifts(1, target?.slot)).toEqual([0, 0, -1, 0, 0, 0, 0]);
  expect(target && fileAfter(dragged, target)).toBeUndefined();
});

test('the open place in Review holds a file until it is past it', () => {
  const dragged = { rows, gone: 5, sorted: 'Review' };

  expect(findTarget(dragged, 3.2, 2)).toEqual({ section: 'Review', slot: 2 });
  expect(findTarget(dragged, 3.2, undefined)).toEqual({ section: 'Files' });
  expect(findTarget(dragged, 3.6, 2)).toEqual({ section: 'Files' });
});

test('the last file in Review stays there after a small slip', () => {
  const dragged = { rows, gone: 2, sorted: 'Review' };

  expect(findTarget(dragged, 2.4, ownSlot(dragged))).toEqual({ section: 'Review', slot: 1 });
});

test('nothing moves until a place opens in Review', () => {
  expect(shifts(5, undefined)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(ownSlot({ rows, gone: 5, sorted: 'Review' })).toBeUndefined();
});

test('a file from Review reaches each closed list below, because its place stays open', () => {
  const closed = ['Review/', 'Review/a', 'Review/b', 'Files/', 'Done/'].map(row);

  for (const gone of [1, 2]) {
    const dragged = { rows: closed, gone, sorted: 'Review' };

    expect(findTarget(dragged, 2.9, 1)).toEqual({ section: 'Files' });
    expect(findTarget(dragged, 3.4, 1)).toEqual({ section: 'Files' });
    expect(findTarget(dragged, 3.6, 1)).toEqual({ section: 'Done' });
  }
});

test('several files leave theirs where they are and open one place', () => {
  expect(shifts(undefined, 0)).toEqual([0, 1, 1, 1, 1, 1, 1]);
});

test('without the sorted list, a file is over one of the others', () => {
  const others = rows.slice(3);

  expect(findTarget({ rows: others, gone: 1, sorted: 'Review' }, 0, undefined)).toEqual({
    section: 'Files',
  });
});
