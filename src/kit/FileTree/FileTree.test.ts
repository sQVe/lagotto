import { expect, test } from 'vitest';

import { describeFolder, describeFolders, describeRow, readKey, topRow } from './FileTree.ts';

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

test.for([
  ['M', 1, '1 left', 'Label · 1 changed line not viewed'],
  ['A', 12, 'A 12 left', 'Label · 12 changed lines not viewed'],
] as const)('a row viewed in part says what is left', ([status, left, text, words]) => {
  expect(describeRow({ status, label: 'Label' }, false, left)).toEqual({ text, words });
});

test('a row that the filter leaves out says why it still shows', () => {
  const words = 'Label · Viewed · Not in the filter';

  expect(describeRow({ status: 'M', label: 'Label' }, true, 0, true)).toEqual({ text: '✓', words });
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

const folders = ['Code/', 'Code/src/', 'Code/src/ui/', 'Docs/', 'Docs/guides/'];

test.for([
  ['every folder is open', [], { open: true, closed: false }],
  ['an inner folder is closed', ['Code/src/ui/'], { open: true, closed: true }],
  ['an open folder is out of sight', ['Code/src/', 'Docs/guides/'], { open: false, closed: true }],
  ['headings hide the open folders', ['Code/', 'Docs/'], { open: false, closed: true }],
] as const)('with headings, %s', ([, closed, folds]) => {
  expect(describeFolders(folders, new Set(closed), true)).toEqual(folds);
});

test.for([
  ['every folder is open', [], { open: true, closed: false }],
  ['the outermost are closed', ['Code/', 'Docs/'], { open: false, closed: true }],
  ['one is open', ['Code/'], { open: true, closed: true }],
] as const)('without headings, %s', ([, closed, folds]) => {
  expect(describeFolders(folders, new Set(closed), false)).toEqual(folds);
});

test('files without folders have none open or closed', () => {
  expect(describeFolders([], new Set(), false)).toEqual({ open: false, closed: false });
  expect(describeFolders(['Code/'], new Set(), true)).toEqual({ open: false, closed: false });
});

const joined = 'src\u2009\u2215\u2009ui/';

test.for([
  ['the inner one', ['src/ui/']],
  ['the outer one', ['src/']],
] as const)('a row that two folders share is closed when %s is', ([, closed]) => {
  expect(describeFolders([joined], new Set(closed), false)).toEqual({ open: false, closed: true });
});

test('a closed folder without listed files does not count', () => {
  expect(describeFolders(['src/'], new Set(['docs/']), false)).toEqual({
    open: true,
    closed: false,
  });
});

test.for([
  ['src/ui/button.ts', 'src/'],
  ['README.md', 'README.md'],
  ['', ''],
] as const)('the first row above %s is “%s”', ([path, row]) => {
  expect(topRow(path)).toBe(row);
});

const plain = { ctrlKey: false, metaKey: false, shiftKey: false, repeat: false };

test.for([
  ['Space alone', { key: ' ' }, undefined],
  ['an arrow alone', { key: 'ArrowDown' }, undefined],
  ['Ctrl+Space', { key: ' ', ctrlKey: true }, 'toggle'],
  ['Space held down with Ctrl', { key: ' ', ctrlKey: true, repeat: true }, 'nothing'],
  ['Shift+Down', { key: 'ArrowDown', shiftKey: true }, 'down'],
  ['Shift+Up', { key: 'ArrowUp', shiftKey: true }, 'up'],
  ['Ctrl+A', { key: 'a', ctrlKey: true }, 'nothing'],
  ['⌘+A', { key: 'a', metaKey: true }, 'nothing'],
  ['Ctrl+K', { key: 'k', ctrlKey: true }, undefined],
] as const)('reads %s in the tree', ([, event, act]) => {
  expect(readKey({ ...plain, ...event })).toBe(act);
});
