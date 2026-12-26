import { describe, expect, it } from 'vitest';

import type { Side } from '../layout/place.ts';
import { findAgain, readLines } from './sameLine.ts';

const seen = (side: Side, number: number, text: string) => ({
  side,
  number,
  text,
  isChanged: true,
  offset: 0,
  top: number,
  start: number,
});

const page = (number: number, text: string) => ({ page: number, lines: readLines(text) });

it('numbers the lines of both versions', () => {
  const { left, right } = readLines('@@ -4,2 +5,3 @@ fn\n same\n-old\n+new\n+@@ -1 +1 @@\n');

  expect(left.map(({ number, text }) => [number, text])).toEqual([
    [4, 'same'],
    [5, 'old'],
  ]);

  expect(right.map(({ number, text }) => [number, text])).toEqual([
    [5, 'same'],
    [6, 'new'],
    [7, '@@ -1 +1 @@'],
  ]);
});

describe('findAgain', () => {
  it('finds an old line by its number while the base is the same', () => {
    const pages = [page(3, '@@ -1,2 +1,2 @@\n a\n }\n'), page(4, '@@ -9,2 +12,2 @@\n }\n b\n')];
    const line = seen('left', 9, '}');

    expect(findAgain([line], pages, true)).toEqual({ line, page: 4, place: 0 });
    // The same text is in two places, and nothing around it says which one it was.
    expect(findAgain([line], pages, false)).toBeUndefined();
  });

  it('finds an unchanged line that another diff adds', () => {
    const pages = [page(7, '@@ -0,0 +1,3 @@\n+one\n+two\n+three\n')];

    const lines = [
      seen('right', 1, 'was one'),
      { ...seen('left', 2, 'two'), isChanged: false },
      { ...seen('left', 3, 'three'), isChanged: false },
    ];

    expect(findAgain(lines, pages, false, { isSure: true, isSameCode: true })).toMatchObject({
      line: { side: 'right', text: 'two' },
      page: 7,
      place: 1,
    });
  });

  it('goes on with the next line of other code before one that was added elsewhere', () => {
    const pages = [page(7, '@@ -8,2 +8,4 @@\n eight\n nine\n+seven\n+eight\n')];

    const lines = [
      { ...seen('left', 7, 'seven'), isChanged: false },
      { ...seen('left', 8, 'eight'), isChanged: false },
    ];

    expect(findAgain(lines, pages, false, { isSure: false })).toMatchObject({
      line: { text: 'eight' },
      place: 0,
    });
  });

  it('knows an added line by the unchanged lines around it', () => {
    const pages = [page(7, '@@ -0,0 +1,3 @@\n+one\n+new\n+three\n')];

    const lines = [
      seen('left', 2, 'old'),
      seen('right', 2, 'new'),
      { ...seen('left', 3, 'three'), isChanged: false, newNumber: 3 },
    ];

    expect(findAgain(lines, pages, false, { isSure: true })).toMatchObject({
      line: { side: 'right', text: 'new' },
      place: 1,
    });
  });

  it('finds an added line that moved down', () => {
    const pages = [page(7, '@@ -0,0 +1,4 @@\n+import x\n+\n+one\n+two\n')];
    const line = seen('right', 1, 'one');

    expect(findAgain([line, seen('right', 2, 'two')], pages, true)).toEqual({
      line,
      page: 7,
      place: 2,
    });
  });

  it('goes on to the next line when the first is gone', () => {
    const pages = [page(0, '@@ -0,0 +1,2 @@\n+changed\n+two\n')];
    const second = seen('right', 2, 'two');

    expect(findAgain([seen('right', 1, 'one'), second], pages, true)).toMatchObject({
      line: second,
      place: 1,
    });
  });

  it('tells lines with the same text apart by the lines around them', () => {
    const pages = [page(0, '@@ -0,0 +1,6 @@\n+new\n+return x\n+}\n+b\n+return x\n+}\n')];
    const lines = [seen('right', 1, 'return x'), seen('right', 2, '}')];
    const other = [seen('right', 3, 'b'), seen('right', 4, 'return x')];

    // Both places fit as well, so the closest one wins.
    expect(findAgain(lines, pages, true)).toMatchObject({ place: 1 });
    expect(findAgain(other.toReversed(), pages, true)).toMatchObject({ place: 4 });
  });

  it('is only sure of a line when one around it with some text is the same', () => {
    const pages = [page(0, '@@ -0,0 +1,3 @@\n+other\n+return total\n+}\n')];
    const lines = [seen('right', 8, 'return total'), seen('right', 9, '}')];

    expect(findAgain(lines, pages, true, { isSure: true })).toBeUndefined();
    expect(findAgain(lines, pages, true)).toMatchObject({ place: 1 });
  });

  it('finds nothing in a file that was written anew', () => {
    const pages = [page(0, '@@ -0,0 +1,2 @@\n+x\n+}\n')];

    expect(
      findAgain([seen('right', 1, 'one'), seen('right', 2, '}')], pages, true),
    ).toBeUndefined();
  });
});
