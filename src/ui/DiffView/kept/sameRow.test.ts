import { expect, test } from 'vitest';

import type { Row } from '../prose/markdown.ts';
import { findRow } from './sameRow.ts';

const rowOf = (text: string, start: number, parts: Row['parts'] = [{ text, marks: [] }]): Row => ({
  start,
  end: start + 1,
  style: 'p',
  raw: text,
  parts,
  page: 0,
  editPages: [],
  changed: false,
  hidden: false,
});

const seenAs = (...texts: string[]) => texts.map((text, at) => ({ text, top: at * 30 }));

test('tells rows with the same text apart by those around them', () => {
  const rows = ['Part 1', 'install', 'Part 2', 'install', 'End'].map((text, start) =>
    rowOf(text, start),
  );

  const [above, current, below] = seenAs('Part 2', 'install', 'End');
  const seen = [current, below, above].flatMap((row) => row ?? []);

  expect(findRow(seen, rows)).toEqual({ row: rows[3], top: 30 });
});

test('goes on with the next row when the first is gone', () => {
  const rows = ['One', 'Two'].map((text, start) => rowOf(text, start));

  expect(findRow(seenAs('Gone', 'Two'), rows)).toEqual({ row: rows[1], top: 30 });
  expect(findRow(seenAs('Gone'), rows)).toBeUndefined();
});

test('finds a row whose struck out words differ', () => {
  const row = rowOf('', 0, [
    { text: 'A ', marks: [] },
    { text: 'small ', marks: [], tag: 'del' },
    { text: 'can', marks: [] },
  ]);

  expect(findRow(seenAs('A can'), [row])).toEqual({ row, top: 0 });
});
