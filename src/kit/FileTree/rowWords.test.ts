import { expect, test } from 'vitest';

import { changedLines, describeFolder, describeRow } from './rowWords.ts';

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
  ['M', ''],
  ['?', 'A'],
] as const)('a viewed row with status %s shows “%s”', ([status, text]) => {
  const words = 'Label · Viewed';

  expect(describeRow({ status, label: 'Label' }, true)).toEqual({ text, words });
});

test.for([
  ['M', 1, '1 left', 'Label · 1 changed line not viewed'],
  ['A', 12, 'A 12 left', 'Label · 12 changed lines not viewed'],
  // What is left can be in whitespace changes that are hidden.
  ['M', 0, '0 left', 'Label · 0 changed lines not viewed'],
] as const)('a row viewed in part says what is left', ([status, left, text, words]) => {
  expect(describeRow({ status, label: 'Label' }, false, left)).toEqual({ text, words });
});

test.for([
  ['M', 84, 'Label · 84 changed lines'],
  ['A', 1, 'Label · 1 changed line'],
  ['R', 0, 'Label'],
] as const)(
  'the tooltip of a row with status %s and %i changed lines says “%s”',
  ([status, lines, words]) => {
    expect(describeRow({ status, label: 'Label', lines }, false)).toMatchObject({ words });
  },
);

test('only a row viewed in part shows a number, for what is left', () => {
  const file = { status: 'M', label: 'Label', lines: 84 };

  expect(describeRow(file, false)).toMatchObject({ text: '' });
  expect(describeRow(file, false, 3)).toMatchObject({ text: '3 left' });
  expect(describeRow(file, true)).toEqual({ text: '', words: 'Label · Viewed' });
});

test('a row that nobody read says so, and not how many lines are left', () => {
  const file = { status: 'A', label: 'Label', lines: 84, unread: true };

  expect(describeRow(file, false)).toEqual({ text: 'A', words: 'Label · Not read' });
});

const spaced = {
  additions: 9,
  deletions: 3,
  quiet: { additions: 2, deletions: 1 },
};

test.for([
  ['hidden', { hideWhitespace: true, exposed: [] }, 3],
  ['shown', { hideWhitespace: false, exposed: [] }, 12],
  ['shown in this file only', { hideWhitespace: true, exposed: [4] }, 12],
] as const)('counts the lines on screen with whitespace changes %s', ([, whitespace, lines]) => {
  expect(changedLines(spaced, 4, whitespace)).toBe(lines);
});

test('a row that the filter leaves out says why it still shows', () => {
  const words = 'Label · Viewed · Not in the filter';

  expect(describeRow({ status: 'M', label: 'Label' }, true, undefined, true)).toEqual({
    text: '',
    words,
  });
});

test('a closed folder says what it hides, and whether the current file is in it', () => {
  expect(describeFolder(1, false)).toEqual({ text: '1 file', words: '1 file' });

  expect(describeFolder(23, true)).toEqual({
    text: '23 files',
    words: '23 files, including the current file',
  });

  expect(describeFolder(23, false, 2)).toEqual({
    text: '23 files',
    words: '23 files · 2 selected',
  });
});
