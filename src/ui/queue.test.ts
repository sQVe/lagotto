import { expect, test } from 'vitest';

import type { Mark, Part } from '../core/review.ts';
import { placesOf, putOff, turnReview } from './queue.ts';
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
  unsavedMarks: new Array<typeof Mark.Type>(),
};

test('a file goes last in Review and the next one in Files follows, around the end', () => {
  const first = turnReview(start, 3);

  expect(first).toMatchObject({ model: { queue: waiting(3) }, marks: [], next: 4 });

  const model = { ...first.model, listed: [3, 0, 1, 2, 4] };

  expect(turnReview(model, 4)).toMatchObject({ model: { queue: waiting(3, 4) }, next: 0 });
});

test('a file in Review goes back to Files, and the reader stays with it', () => {
  const turned = turnReview({ ...start, queue: waiting(3, 4) }, 3);

  expect(turned).toMatchObject({ model: { queue: waiting(4) }, next: undefined });
});

test('a viewed file is to view again once it goes to Review', () => {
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
  ['the last file in Review', 1],
  ['a file in Files', 3],
] as const)('%s cannot be put off', ([, index]) => {
  expect(putOff({ ...start, queue: waiting(2, 0, 1) }, [2, 0, 1], index)).toBeUndefined();
});

test('a file marked as viewed leaves Review, and the first one there follows', () => {
  const inFiles = { ...start, listed: [4, 2, 0, 1, 3], queue: waiting(4, 2) };

  // Sorting through Files goes on there, until none is left.
  expect(turnViewed(inFiles, 1)).toMatchObject({ next: 3, below: 3 });
  expect(turnViewed(start, 4)).toMatchObject({ next: 0, below: 3 });
  expect(turnViewed(inFiles, 3)).toMatchObject({ next: 0 });
  expect(turnViewed({ ...inFiles, viewed: [0, 1] }, 3)).toMatchObject({ next: 4 });

  expect(turnViewed(inFiles, 2)).toMatchObject({ model: { queue: waiting(4) }, next: 4 });

  // The filter leaves out the other file in Review.
  const listed = [2, 0, 1, 3];

  expect(turnViewed({ ...inFiles, listed }, 2)).toMatchObject({ next: 0 });
});

test('moves are saved in the order of Review, as files are now', () => {
  const queue = [...waiting(2), { index: 0, off: true }];

  expect(placesOf({ queue }, [0, 3, 2, 0])).toEqual([
    { index: 3, place: 'files' },
    { index: 2, place: 'review', off: false },
    { index: 0, place: 'review', off: true },
  ]);

  // A move that is saved late takes along what came after it.
  expect(placesOf({ queue }, [2])).toEqual([
    { index: 2, place: 'review', off: false },
    { index: 0, place: 'review', off: true },
  ]);
});
