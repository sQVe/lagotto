import { expect, test } from 'vitest';

import { describeFolders, readKey, topRow } from './FileTree.ts';

const folders = ['Code/', 'Code/src/', 'Code/src/ui/', 'Docs/', 'Docs/guides/'];

test.for([
  ['every folder is open', [], { open: true, closed: false }],
  ['an inner folder is closed', ['Code/src/ui/'], { open: true, closed: true }],
  ['an open folder is out of sight', ['Code/src/', 'Docs/guides/'], { open: false, closed: true }],
  ['headings hide the open folders', ['Code/', 'Docs/'], { open: false, closed: true }],
] as const)('with headings, %s', ([, closed, folds]) => {
  expect(describeFolders(folders, new Set(closed), 1)).toEqual(folds);
});

test.for([
  ['every folder is open', [], { open: true, closed: false }],
  ['the outermost are closed', ['Code/', 'Docs/'], { open: false, closed: true }],
  ['one is open', ['Code/'], { open: true, closed: true }],
] as const)('without headings, %s', ([, closed, folds]) => {
  expect(describeFolders(folders, new Set(closed), 0)).toEqual(folds);
});

test('a folder is open only when each heading above it is', () => {
  const rows = ['Files/', 'Files/Code/', 'Files/Code/src/'];

  expect(describeFolders(rows, new Set(), 2)).toEqual({ open: true, closed: false });
  expect(describeFolders(rows, new Set(['Files/Code/']), 2)).toMatchObject({ open: false });
  expect(describeFolders(rows, new Set(['Files/']), 2)).toMatchObject({ open: false });
});

test('files without folders have none open or closed', () => {
  expect(describeFolders([], new Set(), 0)).toEqual({ open: false, closed: false });
  expect(describeFolders(['Code/'], new Set(), 1)).toEqual({ open: false, closed: false });
});

const joined = 'src\u2009\u2215\u2009ui/';

test.for([
  ['the inner one', ['src/ui/']],
  ['the outer one', ['src/']],
] as const)('a row that two folders share is closed when %s is', ([, closed]) => {
  expect(describeFolders([joined], new Set(closed), 0)).toEqual({ open: false, closed: true });
});

test('a closed folder without listed files does not count', () => {
  expect(describeFolders(['src/'], new Set(['docs/']), 0)).toEqual({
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
