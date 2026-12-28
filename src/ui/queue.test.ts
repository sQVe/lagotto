import { expect, test } from 'vitest';

import type { Cleared, Mark, Part } from '../core/review.ts';
import { clearFiles, moveFiles, placesOf, putOff, turnReview } from './queue.ts';
import { turnViewed } from './viewed.ts';

const waiting = (...indices: number[]) => indices.map((index) => ({ index, off: false }));

const start = {
  review: { files: Array.from({ length: 5 }, () => ({ additions: 1, deletions: 0 })) },
  choices: { hideWhitespace: true },
  exposed: [],
  listed: [0, 1, 2, 3, 4],
  viewed: new Array<number>(),
  replaced: new Array<typeof Part.Type>(),
  parts: new Array<typeof Part.Type>(),
  changed: new Array<number>(),
  queue: waiting(),
  cleared: new Array<typeof Cleared.Type>(),
  unsavedMarks: new Array<typeof Mark.Type>(),
};

test('a file goes last in the queue and the next one in Files follows, around the end', () => {
  const first = turnReview(start, 3);

  expect(first).toMatchObject({ model: { queue: waiting(3) }, marks: [], next: 4 });

  const model = { ...first.model, listed: [3, 0, 1, 2, 4] };

  expect(turnReview(model, 4)).toMatchObject({ model: { queue: waiting(3, 4) }, next: 0 });
});

test('a file in the queue goes back to Files, and the reader stays with it', () => {
  const turned = turnReview({ ...start, queue: waiting(3, 4) }, 3);

  expect(turned).toMatchObject({ model: { queue: waiting(4) }, next: undefined });
});

test('a viewed file is to view again once it goes to the queue', () => {
  const turned = turnReview({ ...start, viewed: [2] }, 2);

  expect(turned).toMatchObject({
    model: { viewed: [], queue: waiting(2) },
    marks: [{ index: 2, viewed: false }],
    next: undefined,
  });
});

test('a file that is put off goes last with the next one to follow', () => {
  const model = { ...start, queue: waiting(2, 0, 1) };
  const queue = [...waiting(2, 1), { index: 0, off: true }];

  expect(putOff(model, [2, 0, 1], 0)).toMatchObject({ model: { queue }, next: 1 });
  expect(putOff(model, [2, 0, 1], 2, [1, 2])).toMatchObject({ next: 1 });
  expect(putOff(model, [2, 0, 1], 2, [2])).toMatchObject({ next: undefined });
});

test.for([
  ['the last file in the queue', 1],
  ['a file in Files', 3],
] as const)('%s cannot be put off', ([, index]) => {
  expect(putOff({ ...start, queue: waiting(2, 0, 1) }, [2, 0, 1], index)).toBeUndefined();
});

test('a file marked as viewed leaves the queue, and the first one there follows', () => {
  const inFiles = { ...start, listed: [4, 2, 0, 1, 3], queue: waiting(4, 2) };

  // Sorting through Files goes on there, until none is left.
  expect(turnViewed(inFiles, 1)).toMatchObject({ next: 3, below: 3 });
  expect(turnViewed(start, 4)).toMatchObject({ next: 0, below: 3 });
  expect(turnViewed(inFiles, 3)).toMatchObject({ next: 0 });
  expect(turnViewed({ ...inFiles, viewed: [0, 1] }, 3)).toMatchObject({ next: 4 });

  expect(turnViewed(inFiles, 2)).toMatchObject({ model: { queue: waiting(4) }, next: 4 });

  // The filter leaves out the other file in the queue.
  const listed = [2, 0, 1, 3];

  expect(turnViewed({ ...inFiles, listed }, 2)).toMatchObject({ next: 0 });
});

test('moves are saved in the order of the queue, as files are now', () => {
  const queue = [...waiting(2), { index: 0, off: true }];

  expect(placesOf({ queue, cleared: [] }, [0, 3, 2, 0])).toEqual([
    { index: 3, place: 'files' },
    { index: 2, place: 'review', off: false },
    { index: 0, place: 'review', off: true },
  ]);

  // A move that is saved late takes along what came after it.
  expect(placesOf({ queue, cleared: [] }, [2])).toEqual([
    { index: 2, place: 'review', off: false },
    { index: 0, place: 'review', off: true, following: true },
  ]);
});

test('cleared files are saved as such, and undo puts them back', () => {
  const { model } = clearFiles({ ...start, cleared: [{ index: 1, changed: true }] }, [1, 3]);

  expect(model.cleared).toEqual([
    { index: 1, changed: false },
    { index: 3, changed: false },
  ]);

  expect(placesOf(model, [1, 3, 4])).toEqual([
    { index: 1, place: 'cleared' },
    { index: 3, place: 'cleared' },
    { index: 4, place: 'files' },
  ]);

  const undone = moveFiles(model, [3], { to: 'files' }).model;

  expect(placesOf(undone, [3], { otherwise: 'uncleared' })).toEqual([
    { index: 3, place: 'uncleared' },
  ]);

  expect(undone.cleared).toEqual([{ index: 1, changed: false }]);
});

test('a cleared file goes back to the queue, and the reader stays with it', () => {
  const { model } = clearFiles(start, [2]);

  expect(turnReview(model, 2)).toMatchObject({
    model: { cleared: [], queue: waiting(2) },
    marks: [],
    next: undefined,
  });
});

test('a cleared file that is viewed is no longer one that nobody read, and never comes next', () => {
  const { model } = clearFiles(start, [1, 2]);

  expect(turnViewed(model, 2)).toMatchObject({
    model: { viewed: [2], cleared: [{ index: 1 }] },
    next: 3,
  });

  expect(turnViewed(model, 0)).toMatchObject({ next: 3 });
  expect(turnReview(model, 0)).toMatchObject({ next: 3 });
});

test.each([
  ['before another one', [2], 0, [2, 0, 1]],
  ['down, before the last one', [0], 1, [0, 1, 2]],
  ['last without a place', [0], undefined, [1, 2, 0]],
  ['together, in the order given', [3, 0], 2, [1, 3, 0, 2]],
])('files move in the queue %s', (_name, files, before, expected) => {
  const model = { ...start, queue: waiting(0, 1, 2) };

  expect(moveFiles(model, files, { to: 'review', before })).toMatchObject({
    model: { queue: waiting(...expected) },
    moved: files,
  });
});

test('files from Done go back to Files, without a mark', () => {
  const model = { ...start, viewed: [0], cleared: [{ index: 1, changed: false }] };

  expect(moveFiles(model, [0, 1, 2], { to: 'files' })).toMatchObject({
    model: { viewed: [], cleared: [] },
    marks: [{ index: 0, viewed: false }],
    moved: [0, 1],
  });
});

test('only files that nobody began go to Done by hand', () => {
  const parts = [{ index: 0, lines: { old: [], new: [[1, 1] as const] }, left: 1 }];
  const model = { ...start, parts, viewed: [1], queue: waiting(2, 0) };
  const { model: turned, moved } = moveFiles(model, [0, 1, 2], { to: 'done' });

  expect(turned).toMatchObject({ queue: waiting(0), cleared: [{ index: 2, changed: false }] });

  expect(placesOf(turned, moved, { waited: [2] })).toEqual([
    { index: 2, place: 'cleared', waited: true },
  ]);
});
