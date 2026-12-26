import { expect, test } from 'vitest';

import { isQuoted, lineWith, namesOthers, reasonText } from './check.ts';

const lines = ['export const openHidden = (id: number) => {', '  const a = 1;', '  }', '  }'];

test.for([
  ['export const openHidden = (id: number) => {', true],
  ['const a = 1;', true],
  ['openHidden = (id', true],
  ['const a = 2;', false],
  // It is in a line, but says nothing about it.
  ['const', false],
  ['}', false],
  ['', false],
] as const)('takes %j for a quote: %s', ([text, expected]) => {
  expect(isQuoted(lines, text)).toBe(expected);
});

test('finds the quoted line nearest to the named one', () => {
  const calls = ['read(file);', 'other();', 'read(file);', 'read(file);'];

  expect(lineWith(calls, { text: 'read(file);', line: 3 })).toBe(3);
  expect(lineWith(calls, { text: '  read(file);', line: 90 })).toBe(4);
  expect(lineWith(calls, { text: 'write(file);', line: 1 })).toBeUndefined();
});

const place = { path: 'src/host.ts', line: 1, text: 'x' };
const paths = ['src/git.ts', 'src/queue.ts'];

test.for([
  ['Adds readDiff, which git.ts calls', undefined, false],
  ['Adds review.files and a.b', undefined, false],
  ['host.ts calls it', place, false],
  ['src/host.ts:12 calls it', place, false],
  ['queue.ts calls it', undefined, true],
  ['app/main.ts and host.ts call it', place, true],
] as const)('tells whether %j names a file without a quote', ([reason, elsewhere, expected]) => {
  const claim = { path: 'src/git.ts', reason, quote: '', ...(elsewhere && { elsewhere }) };

  expect(namesOthers(claim, paths)).toBe(expected);
});

test('shows a reason on one line, without line numbers', () => {
  expect(reasonText(' Called from\nhost.ts:12-14 \u202E')).toBe('Called from host.ts \uFFFD');
});
