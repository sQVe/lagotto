import { expect, test } from 'vitest';

import type { Origin } from './origins.ts';
import { paragraphs } from './paragraphs.ts';

/** Each part of the text that was written in one place, with what is there in the source. */
const written = (source: string) => {
  const lines = source.split('\n');

  const read = ({ from, to }: Origin) =>
    from.line === to.line
      ? (lines[from.line] ?? '').slice(from.column, to.column)
      : [lines[from.line]?.slice(from.column), lines[to.line]?.slice(0, to.column)].join('\n');

  return paragraphs(source, [], new Map(), []).map(({ parts, origins }) => {
    const text = parts.map((part) => part.text).join('');
    let at = 0;

    return origins?.map((origin) => {
      const shown = text.slice(at, at + origin.size);

      at += origin.size;

      return [shown, read(origin)];
    });
  });
};

const same = (...texts: string[]) => texts.map((text) => [text, text]);

test('text beside marks is found between them', () => {
  expect(written('A **bold** and *thin* ~~old~~ `code` word')).toEqual([
    same('A ', 'bold', ' and ', 'thin', ' ', 'old', ' ', 'code', ' word'),
  ]);

  expect(written('`` a`b `` and ` x`')).toEqual([same('a`b', ' and ', ' x')]);
});

test('a word that is also in an address is the one the reader sees', () => {
  expect(written('[a](b.md "b") b, [c] and <http://b.c> b')).toEqual([
    same('a', ' b, [c] and ', 'http://b.c', ' b'),
  ]);
});

test('marks that do nothing are text', () => {
  expect(written('2 * 3 **x and ~~~y~~~')).toEqual([
    same('2 ', '*', ' 3 ', '*', '*', 'x and ', '~', 'y', '~'),
  ]);
});

test('what is written in another way stands for all of it', () => {
  expect(written('a &amp; b \\* ![alt](x.png) c')).toEqual([
    [
      ...same('a '),
      ['&', '&amp;'],
      ...same(' b '),
      ['*', '\\*'],
      ...same(' '),
      ['[Image: alt]', '![alt](x.png)'],
      ...same(' c'),
    ],
  ]);
});

test('a line that goes on has its own place, inside lists and quotes too', () => {
  expect(written('one  \ntwo\nthree')).toEqual([
    [...same('one'), ['\n', ''], ...same('two'), [' ', ''], ...same('three')],
  ]);

  expect(written('- one\n  two\n\n> - three\n>   four')).toEqual([
    [...same('one'), [' ', ''], ...same('two')],
    [...same('three'), [' ', ''], ...same('four')],
  ]);
});

test('headings, code and cells are found', () => {
  expect(written('## Title ##')).toEqual([same('Title')]);
  expect(written('> ```\n> a b\n> ```')[0]).toEqual(same('a b'));

  expect(written('| a | b |\n|---|---|\n| a | **a** |')).toEqual([
    [...same('a'), ['\t', ''], ...same('b')],
    [...same('a'), ['\t', ''], ...same('a')],
  ]);
});

test('text around a carriage return on its own is found', () => {
  const rows = written('# Load\ring\n\n10%\r**50%**\n\n```\n10%\r50%\n```');

  expect(rows.map((row) => row?.map(([, source]) => source))).toEqual([
    ['Load\ring'],
    ['10%\r', '50%'],
    ['10%\r50%'],
  ]);
});

test('code at the end of a file with front matter and Windows line endings is found', () => {
  const rows = written('---\r\ntitle: a\r\n---\r\n\r\n    npm start\r\n');

  expect(rows.at(-1)).toEqual(same('npm start'));
});

test('an escaped | in a cell stands for both characters', () => {
  expect(written('| a |\n|---|\n| `b \\| c` d |')[1]).toEqual([
    ...same('b '),
    ['|', '\\|'],
    ...same(' c', ' d'),
  ]);
});

test('the cells of front matter are found in the lines of their fields', () => {
  expect(written('---\n\'a b\': a b\nc: "d \\u0041"\n---')).toEqual([
    [
      ...same('a b'),
      ['\t', ''],
      ...same('c'),
      ['\n', ''],
      ...same('a b'),
      ['\t', ''],
      ['d A', ' "d \\u0041"'],
    ],
  ]);
});

test('the cells of front matter with Windows line endings end where their text does', () => {
  const source = '---\na: b\nc: "d \\u0041"\n---';

  expect(written(source.replaceAll('\n', '\r\n'))).toEqual(written(source));
});

test('text after a byte order mark is found behind it', () => {
  expect(written('\uFEFF# Title')).toEqual([same('Title')]);
  expect(written('\uFEFF    npm start')).toEqual([same('npm start')]);
});
