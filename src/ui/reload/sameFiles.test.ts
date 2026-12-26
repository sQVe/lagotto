import { expect, it } from 'vitest';

import { nearestNow, sameDiff, sameFiles } from './sameFiles.ts';

const file = (path: string, status = 'M', from?: string) => ({
  path,
  status,
  ...(from === undefined ? {} : { from }),
});

it('follows a file to its new place, and through a rename', () => {
  const before = [file('a'), file('b'), file('c')];
  const same = sameFiles(before, [file('0'), file('a'), file('d', 'R', 'c')]);

  expect([0, 1, 2].map(same.now)).toEqual([1, undefined, 2]);
  expect(same.allNow([2, 1, 0])).toEqual([2, 1]);
  expect([0, 1, 2].map(same.isKnown)).toEqual([false, true, true]);
});

it('tells the deleted version of a file from the new one', () => {
  const both = [file('a', 'D'), file('a', '?')];
  const same = sameFiles(both, both.toReversed());

  expect([0, 1].map(same.now)).toEqual([1, 0]);
});

it('follows a file that was deleted since, and one that came back', () => {
  const deleted = sameFiles([file('a')], [file('a', 'D')]);
  const restored = sameFiles([file('a', 'D')], [file('a')]);

  expect(deleted.now(0)).toBe(0);
  expect(restored.now(0)).toBe(0);
});

it('goes on to the next file in the list when one is gone, or to the last one', () => {
  const same = sameFiles([file('a'), file('b'), file('c')], [file('a'), file('c')]);
  const none = sameFiles([file('a')], []);

  expect(nearestNow(same, [2, 1, 0], 1)).toBe(0);
  expect(nearestNow(same, [2, 0, 1], 1)).toBe(0);
  expect(nearestNow(same, [0, 1, 2], 2)).toBe(1);
  expect(nearestNow(none, [0], 0)).toBeUndefined();
});

it('finds a file again only while its diff is the same', () => {
  const newer = [
    { ...file('0'), version: '1' },
    { ...file('a'), version: '1' },
    { ...file('b'), version: '2' },
    file('c'),
  ];

  expect(sameDiff({ ...file('a'), version: '1' }, newer)).toBe(1);
  expect(sameDiff({ ...file('b'), version: '1' }, newer)).toBeUndefined();
  expect(sameDiff(file('c'), newer)).toBeUndefined();
  expect(sameDiff({ ...file('d'), version: '1' }, newer)).toBeUndefined();
});
