import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { moveFinder } from './moves.ts';

const load = [
  'const load = () => {',
  '  const text = readFile(name);',
  '  return parse(text);',
  '};',
];

const save = [
  'const save = () => {',
  '  const text = format(order);',
  '  return writeFile(name, text);',
  '};',
];

const marked = (marker: string, lines: readonly string[]) => lines.map((line) => marker + line);

/** Finds the moves in a patch whose first line is the first one of the file. */
const movesOf = (...lines: readonly string[]) => {
  const finder = moveFinder();

  finder.hunk(1, 1);

  for (const line of lines) {
    finder.line(line.charAt(0), Buffer.from(line.slice(1)));
  }

  return finder.finish();
};

test('finds two blocks that changed places', () => {
  const moves = movesOf(
    ...marked('-', load),
    ...marked('+', save),
    ' ',
    ' const parse = () => 1;',
    ' ',
    ...marked('-', save),
    ...marked('+', load),
  );

  expect(moves).toEqual([
    [1, 8, 4],
    [8, 1, 4],
  ]);
});

test('finds a block that moved to another hunk', () => {
  const finder = moveFinder();

  finder.hunk(10, 10);

  load.forEach((line) => {
    finder.line('-', Buffer.from(line));
  });

  finder.hunk(200, 196);

  load.forEach((line) => {
    finder.line('+', Buffer.from(line));
  });

  expect(finder.finish()).toEqual([[10, 196, 4]]);
});

test('leaves out the lines of a block that were edited', () => {
  const [first = '', ...rest] = [...load, ...save];

  expect(
    movesOf('-' + first, ...marked('-', rest), ' ', '+const open = () => {', ...marked('+', rest)),
  ).toEqual([[2, 3, 7]]);
});

test.for([
  ['is a single line', ["import { readFile, writeFile } from 'node:fs';"]],
  ['has two lines with words', ['  display: flex;', '  align-items: center;', '}']],
  ['has few characters', ['a();', 'b();', 'c();']],
  ['has signs that are no letters', ['// 🐕🐕🐕🐕🐕', '// 🦴🦴🦴🦴🦴', '// 🐾🐾🐾🐾🐾']],
  ['is indented in another way', undefined],
] as const)('is no move when the block %s', ([, lines]) => {
  const removed = lines ?? load;
  const added = lines ?? load.map((line) => '  ' + line);

  expect(movesOf(...marked('-', removed), ' ', ...marked('+', added))).toEqual([]);
});

test('does not guess which copy of a block moved', () => {
  expect(
    movesOf(...marked('-', load), ' ', ...marked('+', load), ' ', ...marked('+', load)),
  ).toEqual([]);
});

test('joins the lines around a common one, which moved with them', () => {
  const block = [...load, '', ...save];

  expect(movesOf(...marked('-', block), ' ', ...marked('+', block))).toEqual([[1, 2, 9]]);
});

test('finds blocks with letters beyond ASCII', () => {
  const block = ['// Läser in beställningar', '// Överför allt', '// Säger till när det är klart'];

  expect(movesOf(...marked('-', block), ' ', ...marked('+', block))).toEqual([[1, 2, 3]]);
});

test('leaves out a last line that got another line end', () => {
  const finder = moveFinder();
  const block = [...load, 'load();'];

  const take = (marker: string) => {
    for (const line of block) {
      finder.line(marker, Buffer.from(line));
    }
  };

  finder.hunk(1, 1);
  take('+');
  finder.line(' ', Buffer.from(''));
  take('-');
  finder.note();

  expect(finder.finish()).toEqual([[2, 1, 4]]);
});

test('gives up on a file with very many changed lines, also when they are blank', () => {
  const finder = moveFinder();
  const blank = Buffer.from('');

  finder.hunk(1, 1);

  load.forEach((line) => {
    finder.line('-', Buffer.from(line));
  });

  for (let count = 0; count < 200_000; count++) {
    finder.line('+', blank);
  }

  load.forEach((line) => {
    finder.line('+', Buffer.from(line));
  });

  expect(finder.finish()).toEqual([]);
});
