import { expect, test } from 'vitest';

import { describeFolder, describeRow } from './FileTree.ts';

test.for([
  ['M', ''],
  ['A', 'A'],
  ['?', 'A'],
  ['D', 'D'],
  ['R', 'R'],
] as const)('a row with status %s shows “%s”', ([status, text]) => {
  expect(describeRow({ status, label: 'Label' }, false)).toEqual({ text, words: 'Label' });
});

test.for([
  ['M', '✓'],
  ['?', 'A ✓'],
] as const)('a viewed row with status %s shows “%s”', ([status, text]) => {
  const words = 'Label · Viewed';

  expect(describeRow({ status, label: 'Label' }, true)).toEqual({ text, words });
});

test('a closed folder says what it hides, and whether the current file is in it', () => {
  expect(describeFolder(1, false)).toEqual({ text: '1 file', words: '1 file' });

  expect(describeFolder(23, true)).toEqual({
    text: '23 files',
    words: '23 files, including the current file',
  });
});
