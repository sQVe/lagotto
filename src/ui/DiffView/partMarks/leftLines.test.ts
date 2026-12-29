import { expect, test } from 'vitest';

import type { Side } from '../layout/place.ts';
import { firstLeft, nextLeft } from './leftLines.ts';

/** A changed line in each row, from the first one: `-` is removed, `+` added, and `✓` viewed. */
const linesFrom = (text: string) =>
  text.split(' ').map((mark, row) => {
    const side: Side = mark.startsWith('-') ? 'left' : 'right';

    return { side, page: 0, line: row, top: 0, row, isViewed: mark.endsWith('✓') };
  });

test.each([
  ['the first new line', '- - + +', 2],
  ['the first new line that is not viewed', '- - +✓ +', 3],
  ['a removed line when every new one is viewed', '-✓ - +✓ +✓', 1],
  ['the first new line again when all of them are viewed', '-✓ -✓ +✓ +✓', 2],
  ['the first removed line when nothing was added', '- -', 0],
])('starts at %s', (_, text, row) => {
  expect(firstLeft(linesFrom(text))?.row).toBe(row);
});

test.each([
  ['the line below', '+✓ + +', 0, 1],
  ['the next line that is not viewed', '+✓ +✓ +', 0, 2],
  ['nothing when only a line above was skipped', '+ +✓', 1, undefined],
  ['the removed lines when none of them is viewed', '- - +✓', 2, 0],
  ['the removed lines, also past a new line that was skipped', '- - + +✓', 3, 0],
  ['nothing when some removed lines were viewed before', '-✓ - +✓', 2, undefined],
  ['the new lines after the last removed one', '-✓ -✓ + +', 1, 2],
])('goes on to %s', (_, text, from, row) => {
  const lines = linesFrom(text);
  const after = lines[from];

  expect(after && nextLeft(lines, after)?.row).toBe(row);
});

test('goes on to a page further down, and not back to one above', () => {
  const [line] = linesFrom('+');
  const pages = [0, 100, 200].map((top) => Object.assign({}, line, { top }));

  expect(nextLeft(pages, pages[1]!)?.top).toBe(200);
  expect(nextLeft(pages, pages[2]!)).toBeUndefined();
});
