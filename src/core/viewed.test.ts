import { expect, test } from 'vitest';

import { isStillViewed, markViewed, viewedFormat } from './viewed.ts';

const one = { lines: ['a', 'b'], rest: 'r' };
const two = { lines: ['c'], rest: 'r' };

test('marks files, replaces what one changed and takes a mark away', () => {
  const both = markViewed(
    { files: [] },
    new Map([
      ['one.ts', one],
      ['two.ts', two],
    ]),
  );

  expect(both.files.map(({ path }) => path)).toEqual(['one.ts', 'two.ts']);

  const next = markViewed(
    both,
    new Map([
      ['one.ts', two],
      ['two.ts', undefined],
    ]),
  );

  expect(next).toEqual({ files: [{ path: 'one.ts', ...two }] });
});

test.for([
  [{ lines: ['a', 'b'], rest: 'r' }, true],
  [{ lines: ['a'], rest: 'r' }, false],
  [{ lines: ['a', 'b', 'b'], rest: 'r' }, false],
  [{ lines: ['b', 'a'], rest: 'r' }, false],
  [{ lines: ['a', 'b'], rest: 'other' }, false],
] as const)('a viewed file that now changes %j is still viewed: %s', ([now, still]) => {
  expect(isStillViewed({ path: 'one.ts', ...one }, now)).toBe(still);
});

test('reads back what it writes, whatever the name of the file', () => {
  const saved = {
    files: [
      { path: '__proto__', ...one },
      { path: 'a "b"\n.ts', ...two },
    ],
  };

  expect(viewedFormat.parse(viewedFormat.format(saved))).toEqual({ state: 'saved', saved });
});

test('reads version 1', () => {
  const text = '{"version":1,"files":[{"path":"one.ts","lines":["a","b"],"rest":"r"}]}';

  expect(viewedFormat.parse(text)).toEqual({
    state: 'saved',
    saved: { files: [{ path: 'one.ts', ...one }] },
  });
});

test.for([
  ['', 'damaged'],
  ['{"version":1,"files":[{"path":"one.ts"', 'damaged'],
  ['{"version":1,"files":[{"path":"one.ts","lines":["a"]}]}', 'damaged'],
  ['{"version":1,"files":[],"more":1}', 'damaged'],
  ['{"version":0,"files":[]}', 'retired'],
  ['{"version":2,"files":[]}', 'newer'],
] as const)('reads %s as %s', ([text, state]) => {
  expect(viewedFormat.parse(text)).toEqual({ state });
});
