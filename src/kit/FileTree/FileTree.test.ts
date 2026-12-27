import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlScene } from 'effect/ui/html/testing';
import { expect, test } from 'vitest';

import { actsInTree, FileTree, RenderTree } from './FileTree.ts';
import { readKey, readSortKey } from './keys.ts';
import { describeFolders, topRow } from './rows/rows.ts';
import { changedLines, describeFolder, describeRow } from './rows/words.ts';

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

const down = { ...plain, key: 'ArrowDown', altKey: false };

test.for([
  ['Ctrl+Shift+Down', { ctrlKey: true, shiftKey: true }, 1],
  ['⌘+Shift+Down', { metaKey: true, shiftKey: true }, 1],
  ['Ctrl+Shift+Up', { ctrlKey: true, shiftKey: true, key: 'ArrowUp' }, -1],
  ['Alt+Down', { altKey: true }, undefined],
  ['Shift+Down', { shiftKey: true }, undefined],
  ['Ctrl+Down', { ctrlKey: true }, undefined],
  ['Ctrl+Alt+Shift+Down', { ctrlKey: true, altKey: true, shiftKey: true }, undefined],
] as const)('reads %s in a sorted list', ([, event, by]) => {
  expect(readSortKey({ ...down, ...event })).toBe(by);
});

it.effect('says what the reader did before anything else can happen', () =>
  Effect.gen(function* () {
    const props = {
      files: [],
      moves: 0,
      open: true,
      grouped: false,
      filtering: false,
      sections: [],
      outside: undefined,
      viewed: [],
      changed: [],
      queue: [],
      cleared: [],
      commented: [],
      actions: [],
      parts: [],
      hideWhitespace: false,
      exposed: [],
      updated: [],
      outdated: [],
      selection: [],
      selected: 0,
      fold: { closed: false, sequence: 0 },
    };

    const scene = yield* HtmlScene.make(FileTree, props);

    scene.expectMount(RenderTree(props));
    scene.fireCustomEvent(actsInTree, { detail: { _tag: 'Selected', index: 1 } });
    scene.emitted({ _tag: 'Selected', index: 1 });
  }),
);
