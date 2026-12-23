import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { contextPage, indexOldFile, openedIn } from './oldFile.ts';
import type { WrittenHeading } from './oldFile.ts';

const read = (text: string, headings: readonly WrittenHeading[] = [], size = text.length) => {
  const parser = indexOldFile(headings);
  const bytes = Buffer.from(text);

  for (let start = 0; start < bytes.length; start += size) {
    parser.push(bytes.subarray(start, start + size));
  }

  return parser.finish();
};

test.each([
  ['', [0]],
  ['a\n', [0, 2]],
  ['a\nb', [0, 2, 3]],
  ['\n\n', [0, 1, 2]],
  ['a\r\nb\u2028c\n', [0, 3, 9]],
])('finds where each line of %j starts, however it arrives', (text, starts) => {
  expect(read(text).starts).toEqual(starts);
  expect(read(text, [], 1).starts).toEqual(starts);
});

test('finds the last line with a heading above its hunk', () => {
  const text = 'const a = () => {\n  1\n};\nconst a = () => {\n  2\n};\nconst a = () => {\n';
  const written = [{ before: 6, bytes: 'const a = () => {' }];

  for (const size of [1, 7, text.length]) {
    expect(read(text, written, size).headings).toEqual([{ gap: 0, line: 4, text: 'const a = ()' }]);
  }
});

test('finds a heading that Git cut or took from an indented line', () => {
  const long = 'function ' + 'ä'.repeat(60);
  const cut = Buffer.from(long).subarray(0, 80).toString('latin1');

  const { headings } = read(long + '\n    def inner():\nend\nend', [
    { before: 2, bytes: cut },
    { before: 4, bytes: 'def inner():' },
  ]);

  expect(headings).toEqual([
    { gap: 0, line: 1, text: 'function ' + 'ä'.repeat(35) },
    { gap: 1, line: 2, text: 'def inner():' },
  ]);
});

test('leaves out a heading that is empty or not in the file', () => {
  const { headings } = read('a\n\nb\n', [
    { before: 2, bytes: '' },
    { before: 3, bytes: 'c' },
  ]);

  expect(headings).toEqual([]);
});

test('writes lines as unchanged, whatever ends the last one', () => {
  const page = '@@ -4,3 +6,3 @@\n +a\n \n \tb\r\n';

  expect(contextPage('+a\n\n\tb\r\n', { old: 4, next: 6, lines: 3 })).toBe(page);
  expect(contextPage('a', { old: 1, next: 1, lines: 1 })).toBe('@@ -1,1 +1,1 @@\n a\n');
  expect(contextPage('\n', { old: 1, next: 1, lines: 1 })).toBe('@@ -1,1 +1,1 @@\n \n');
});

test('opens only what the diff hides', () => {
  const { starts } = read('a\nb\nc\nd\ne\nf\ng\nh\n');
  const old = { starts, isNew: false };

  const gaps = [
    [1, 1, 2],
    [4, 5, 2],
    [6, 9, 0],
    [7, 9],
  ] as const;

  expect(openedIn(old, gaps, [[2, 6]])).toEqual([
    { old: 2, next: 2, start: 2, end: 4 },
    { old: 4, next: 5, start: 6, end: 10 },
  ]);

  const rest = { old: 7, next: 9, start: 12, end: 16 };

  expect(
    openedIn(old, gaps, [
      [3, 3],
      [8, 99],
    ]),
  ).toEqual([rest]);

  // The new version has a line more before the second gap.
  const next = { starts: [0, 2, 4, 6, 9, 11, 13], isNew: true };

  expect(openedIn(next, [[4, 5, 2]], [[6, 6]])).toEqual([{ old: 5, next: 6, start: 11, end: 13 }]);
});
