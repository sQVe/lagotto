import { expect, test } from 'vitest';

import { wholeLines } from './codeRange.ts';
import { pickedText, selectedText } from './copiedText.ts';
import { proseCopy } from './passage.ts';
import { wordAt } from './selection.ts';

test('copies partial lines across recycled pages in either direction', async () => {
  const pages = ['@@ -1,2 +1,2 @@\n-a\n+hi🦊\n tab\there\n', '@@ -3 +3 @@\n-old\n+end!\n'];
  const start = { page: 0, line: 0, offset: 2 };
  const end = { page: 1, line: 0, offset: 3 };
  const read = async (index: number) => pages[index] ?? '';

  expect(await selectedText(start, end, 'right', { pages: [0, 1], read })).toBe(
    '🦊\ntab\there\nend',
  );

  expect(await selectedText(end, start, 'right', { pages: [0, 1], read })).toBe(
    '🦊\ntab\there\nend',
  );

  expect(await selectedText({ ...start, offset: 0 }, end, 'left', { pages: [0, 1], read })).toBe(
    'a\ntab\there\nold',
  );
});

const numbered = async (page: number) => '@@ -0,0 +1 @@\n+page ' + page + '\n';

test('copy skips collapsed pages without reading their content', async () => {
  const requested: number[] = [];

  const read = async (page: number) => {
    requested.push(page);

    return numbered(page);
  };

  const start = { page: 0, line: 0, offset: 0 };
  const end = { page: 2, line: 0, offset: 6 };

  expect(await selectedText(start, end, 'right', { pages: [0, 2], read })).toBe('page 0\npage 2');
  expect(requested).toEqual([0, 2]);
});

test('copies pages in screen order in either direction', async () => {
  const start = { page: 3, line: 0, offset: 0 };
  const end = { page: 1, line: 0, offset: 6 };
  const pages = [3, 0, 1, 4];

  expect(await selectedText(start, end, 'right', { pages, read: numbered })).toBe(
    'page 3\npage 0\npage 1',
  );

  expect(await selectedText(end, start, 'right', { pages, read: numbered })).toBe(
    'page 3\npage 0\npage 1',
  );
});

test('copies what was on screen when the copy started', async () => {
  const pages = [0, 1, 2];
  const start = { page: 0, line: 0, offset: 0 };
  const end = { page: 2, line: 0, offset: 6 };
  const copied = selectedText(start, end, 'right', { pages, read: numbered });

  pages.splice(0, 3, 2, 0);

  expect(await copied).toBe('page 0\npage 1\npage 2');
});

test('starts at the hunk header, not after a Unicode line separator in a header', async () => {
  const name = 'x\u2028@@ y';
  const page = `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n-a\n+b\n`;
  const read = async () => page;
  const point = { page: 0, line: 0, offset: 0 };

  expect(await selectedText(point, { ...point, offset: 1 }, 'right', { pages: [0, 1], read })).toBe(
    'b',
  );
});

const at = (page: number, line: number) => ({ page, line });

test.each([
  ['the new version', ['@@ -1,2 +1,3 @@\n-old\n+new\n same\n+more\n'], 'new\nsame\nmore'],
  [
    'the old version when nothing is added',
    ['@@ -1,2 +1 @@\n-old\n same\n-gone\n'],
    'old\nsame\ngone',
  ],
])('copies %s of a change', async (_, pages, copied) => {
  const read = async (page: number) => pages[page] ?? '';

  const ranges = [
    wholeLines('left', at(0, 0), at(0, Infinity)),
    wholeLines('right', at(0, 0), at(0, Infinity)),
  ];

  expect(
    await pickedText([{ kind: 'code', ranges }], { pages: [0], read }, (page) => Number(page)),
  ).toBe(copied);
});

test('copies the new version of a change that starts with a page of removed lines', async () => {
  const pages = ['@@ -1,2 +1 @@\n before\n-old\n', '@@ -3 +2,2 @@\n+new\n after\n'];
  const read = async (page: number) => pages[page] ?? '';

  const ranges = [wholeLines('left', at(0, 1), at(1, -1)), wholeLines('right', at(0, 1), at(1, 0))];

  expect(
    await pickedText([{ kind: 'code', ranges }], { pages: [0, 1], read }, (page) => Number(page)),
  ).toBe('new');
});

const beforeAddition = async () => '@@ -1,2 +1,2 @@\n-old\n same\n+next\n';

test('does not take lines added after a change for a part of it', async () => {
  const ranges = [wholeLines('left', at(0, 0), at(0, 1)), wholeLines('right', at(0, 0), at(0, 0))];

  const copied = await pickedText(
    [{ kind: 'code', ranges }],
    { pages: [0], read: beforeAddition },
    (page) => Number(page),
  );

  expect(copied).toBe('old\nsame');
});

test('ignores a caret and copies a reverse prose selection without controls', () => {
  const rows = ['one', 'two'];
  const start = { rows, line: 0, offset: 1 };
  expect(proseCopy(start, { ...start })).toBeUndefined();
  expect(proseCopy({ rows, line: 1, offset: 2 }, start)).toBe('ne\ntw');
});

test('forwards the viewport lifetime to copy reads', async () => {
  const { signal } = new AbortController();

  const read = async (_: number, lifetime?: AbortSignal) =>
    '@@ -0,0 +1 @@\n+' + (lifetime === signal ? 'owned' : 'lost') + '\n';

  const start = { page: 0, line: 0, offset: 0 };
  const end = { ...start, offset: 5 };

  expect(await selectedText(start, end, 'right', { pages: [0], read, signal })).toBe('owned');
});

test.each([
  ['the start of a word', 'const total = 1;', 6, 'total'],
  ['the end of a word', 'const total = 1;', 10, 'total'],
  ['a name with digits and underscores', '(batch160_2)', 3, 'batch160_2'],
  ['one part of a path', 'item.count', 6, 'count'],
  ['a word with accents', 'en räksmörgås!', 5, 'räksmörgås'],
  ['a word with an apostrophe', "It doesn't.", 5, "doesn't"],
  ['a word with a curly apostrophe', 'Now it’s here', 7, 'it’s'],
  ['a letter before a string', "f'some text'", 0, 'f'],
  ['a sign between two words', 'total=1', 5, '='],
  ['the last of some signs', 'a => b', 3, '=>'],
  ['past the end of the line', 'return total;\n', 14, ';'],
  ['before the start of the line', 'total', -1, 'total'],
  ['spaces', '    return', 2, '    '],
  ['an empty line', '\n', 0, ''],
])('a double-click on %s selects it', (_, text, character, word) => {
  const [start, end] = wordAt(text, character);

  expect(text.slice(start, end)).toBe(word);
});
