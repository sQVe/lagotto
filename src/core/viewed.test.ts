import { expect, test } from 'vitest';

import { isStillViewed, markViewed, viewedFormat } from './viewed.ts';

const file = { path: 'one.ts', deleted: false };
const one = { lines: ['a', 'b'], rest: 'r' };
const two = { lines: ['c'], rest: 'r' };

test('marks a deleted file and a new one at its path, replaces a mark and takes one away', () => {
  const both = markViewed({ files: [] }, [
    { ...file, changes: one },
    { ...file, deleted: true, changes: two },
  ]);

  expect(both.files.map(({ deleted }) => deleted)).toEqual([false, true]);

  const next = markViewed(both, [
    { ...file, changes: two },
    { ...file, deleted: true, changes: undefined },
  ]);

  expect(next).toEqual({ files: [{ ...file, ...two }] });
});

test.for([
  [{ lines: ['a', 'b'], rest: 'r' }, true],
  [{ lines: ['a'], rest: 'r' }, false],
  [{ lines: ['a', 'b', 'b'], rest: 'r' }, false],
  [{ lines: ['b', 'a'], rest: 'r' }, false],
  [{ lines: ['a', 'b'], rest: 'other' }, false],
] as const)('a viewed file that now changes %j is still viewed: %s', ([now, still]) => {
  expect(isStillViewed({ ...file, ...one }, now)).toBe(still);
});

test('reads back what it writes, whatever the name of the file', () => {
  const saved = {
    files: [
      { path: '__proto__', deleted: false, ...one },
      { path: 'a "b"\n.ts', deleted: true, ...two },
    ],
  };

  expect(viewedFormat.parse(viewedFormat.format(saved))).toEqual({ state: 'saved', saved });
});

test('reads version 1', () => {
  const text =
    '{"version":1,"files":[{"path":"one.ts","deleted":false,"lines":["a","b"],"rest":"r"}]}';

  expect(viewedFormat.parse(text)).toEqual({
    state: 'saved',
    saved: { files: [{ ...file, ...one }] },
  });
});

test.for([
  ['', 'damaged'],
  ['{"version":1,"files":[{"path":"one.ts"', 'damaged'],
  ['{"version":1,"files":[{"path":"one.ts","deleted":false,"lines":["a"]}]}', 'damaged'],
  ['{"version":1,"files":[],"more":1}', 'damaged'],
  ['{"version":0,"files":[]}', 'retired'],
  ['{"version":2,"files":[]}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(viewedFormat.parse(text)).toEqual({ state });
});
