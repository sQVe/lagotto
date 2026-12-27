import { expect, test } from 'vitest';

import { placeFiles, requeue } from './queue.ts';
import type { PlacedFile } from './queue.ts';

const file = (path: string) => ({ path, deleted: false });

const review = (path: string, off?: boolean): PlacedFile => ({
  ...file(path),
  place: 'review',
  off,
});

const queue = ['a', 'b', 'c'].map(file);

test('files go to the end in their order, and the others keep theirs', () => {
  expect(placeFiles(queue, [review('b', true), review('d')])).toEqual([
    file('a'),
    file('c'),
    { ...file('b'), off: true },
    file('d'),
  ]);
});

test('a file that is no longer put off says so', () => {
  const off = placeFiles([], [review('a', true)]);

  expect(placeFiles(off, [review('a')])).toEqual([file('a')]);
});

test('a file can leave the queue, and a deleted file is not the new one at its path', () => {
  const places = [{ ...file('a'), place: 'files' as const }];

  expect(placeFiles([file('a')], places)).toEqual([]);

  expect(placeFiles([{ path: 'a', deleted: true }], places)).toEqual([
    { path: 'a', deleted: true },
  ]);
});

test('done files leave, and others come first unless they wait already', () => {
  const done = new Set([JSON.stringify(['b', false])]);

  expect(requeue(queue, { done, first: [file('c'), file('d')] })).toEqual([
    file('d'),
    file('a'),
    file('c'),
  ]);

  // Two marks of one save can change a file and finish it.
  expect(requeue([], { done, first: [file('b')] })).toEqual([]);
});

test('undo puts separate groups back before their own neighbours', () => {
  const follow = (path: string) => ({ ...review(path), following: true as const });

  expect(placeFiles(queue, [review('x'), follow('b'), review('y'), follow('c')])).toEqual(
    ['a', 'x', 'b', 'y', 'c'].map(file),
  );
});
