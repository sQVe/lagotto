import { expect, test } from 'vitest';

import { noLines } from '../../../core/lineRanges.ts';
import { compareDocuments, contextRows } from '../prose/markdown.ts';
import type { Row } from '../prose/markdown.ts';
import type { Covered } from './lines.ts';
import { coverRows, markRows, placeInRows } from './rendered.ts';
import { wordsIn } from './words.ts';

const rowsOf = (base: string, after: string) =>
  compareDocuments({
    base,
    after,
    pages: [],
    oldPages: [],
    edits: new Map(),
    oldEdits: new Map(),
    whitespace: new Set(),
    editPages: [],
    changed: noLines,
  });

const textOf = (row: Row | undefined) => row?.parts.map(({ text }) => text).join('');

const base = `# Title

First one here.

Going away now.

Last
of all.
`;

const after = `# Title

First one here.

A wholly new paragraph.

Last
of all.
`;

const rows = rowsOf(base, after);

const isIn = (...texts: string[]) =>
  new Set(rows.filter((row) => texts.includes(textOf(row) ?? '')));

const about = (old: Covered['lines']['old'], next: Covered['lines']['new']): Covered => ({
  lines: { old, new: next },
  under: next.length > 0 ? 'new' : 'old',
});

test('a row is about the lines that it was written as', () => {
  expect(coverRows(rows, isIn('Last of all.'))).toEqual(about([], [[7, 8]]));
  expect(coverRows(rows, isIn('Going away now.'))).toEqual(about([[5, 5]], []));
});

test('rows after each other are about the lines between them too', () => {
  const picked = isIn('First one here.', 'Going away now.', 'A wholly new paragraph.');

  expect(coverRows(rows, picked)).toEqual(about([[5, 5]], [[3, 5]]));
});

test('rows apart are separate places', () => {
  expect(coverRows(rows, isIn('Title', 'Last of all.'))).toEqual(
    about(
      [],
      [
        [1, 1],
        [7, 8],
      ],
    ),
  );
});

test('no picked row is about nothing', () => {
  expect(coverRows(rows, isIn())).toBeUndefined();
});

test.for([
  ['a line within its row', about([], [[8, 8]]), 'Last of all.', 1],
  ['a deleted line', about([[5, 5]], []), 'Going away now.', 1],
  ['an old line that did not change', about([[3, 3]], []), 'First one here.', 1],
  ['the last of several rows', about([], [[1, 8]]), 'Last of all.', 4],
  ['a blank line, under the row above', about([], [[4, 4]]), 'First one here.', 0],
] as const)('finds the row for %s', ([, covered, text, count]) => {
  const place = placeInRows(rows, covered);

  expect(textOf(rows[place?.at ?? -1])).toBe(text);
  expect(place?.about).toHaveLength(count);
});

test('a comment on hidden rows sits under the row above them', () => {
  const lines = Array.from({ length: 12 }, (_, at) => `Paragraph ${at}.\n`).join('\n');
  const all = rowsOf(lines, `Added.\n\n${lines}\nAdded too.\n`);
  const visible = contextRows(all, new Set());
  const place = placeInRows(visible, about([], [[13, 13]]));

  expect(place?.about).toEqual([]);
  expect(visible[(place?.at ?? 0) + 1]?.gap).toBeDefined();
});

test('joins rows apart, dotted past those between', () => {
  const comment = {
    kind: 'lines' as const,
    id: 'a',
    index: 0,
    text: '',
    ...about(
      [],
      [
        [1, 1],
        [7, 8],
      ],
    ),
  };

  const marks = markRows(rows, [comment], 'a');

  expect(marks.map(({ beside }) => beside)).toEqual([
    'solid',
    'dotted',
    'dotted',
    'dotted',
    'solid',
  ]);

  expect(marks.map(({ isAbout }) => isAbout)).toEqual([true, false, false, false, true]);
  expect(marks.at(-1)?.below).toBeUndefined();
});

const wordsBase = `Some old **words** stay here.

Next one.
`;

const wordsAfter = `Some new **words** stay here.

Next one.
`;

const wordRows = rowsOf(wordsBase, wordsAfter);

/** A comment on the text from one phrase to another one. */
const onWords = (first: string, last = first) => {
  const texts = wordRows.map((row) => textOf(row) ?? '');
  const top = texts.findIndex((text) => text.includes(first));
  const bottom = texts.findIndex((text) => text.includes(last));

  return coverRows(wordRows, new Set(wordRows.slice(top, bottom + 1)), {
    from: texts[top]?.indexOf(first) ?? 0,
    to: (texts[bottom]?.indexOf(last) ?? 0) + last.length,
  });
};

const shownWords = (covered: Covered | undefined) =>
  wordRows.map((row) =>
    covered ? wordsIn(row, covered).map(([from, to]) => textOf(row)?.slice(from, to)) : [],
  );

test('words are about their characters in the source, and are found again', () => {
  const covered = onWords('words');

  expect(covered).toEqual({ ...about([], [[1, 1]]), characters: [11, 16] });
  expect(shownWords(covered)).toEqual([['words'], []]);
});

test('removed words of an edited paragraph are about the old version', () => {
  const covered = onWords('old');

  expect(covered).toEqual({ ...about([[1, 1]], []), characters: [5, 8] });
  expect(shownWords(covered)).toEqual([['old'], []]);
});

test('words from one paragraph into another leave out what was removed between them', () => {
  const covered = onWords('Some', 'Next');

  expect(covered).toEqual({ ...about([], [[1, 3]]), characters: [0, 4] });
  expect(shownWords(covered)).toEqual([['Some ', 'new words stay here.'], ['Next']]);
});

test('all of the text is the whole block', () => {
  expect(onWords('Next one.')).toEqual(about([], [[3, 3]]));
});

test('words of a removed and an added paragraph are about both of them', () => {
  const cut = { from: 6, to: 7 };
  const picked = isIn('Going away now.', 'A wholly new paragraph.');

  expect(coverRows(rows, picked, cut)).toEqual(coverRows(rows, picked));
});

test('only words light up, and not the block that has them', () => {
  const covered = onWords('words') ?? about([], []);

  const marks = markRows(
    wordRows,
    [{ ...covered, kind: 'lines', id: 'a', index: 0, text: 'Why?' }],
    'a',
  );

  expect(marks.map(({ beside, isAbout }) => [beside, isAbout])).toEqual([
    ['solid', false],
    [undefined, false],
  ]);
});

test('words from the front matter into the text below it are only those words', () => {
  const fieldRows = rowsOf('', "---\n'lagotto': minor\nother: field\n---\n\nSome text here.\n");
  const [fields, text] = fieldRows;

  // The table has both keys above both values.
  const at = (word: string) =>
    fields?.parts
      .map((part) => part.text)
      .join('')
      .indexOf(word) ?? 0;

  const covered = coverRows(fieldRows, new Set(fieldRows), { from: at('field'), to: 9 });

  expect(covered).toEqual({ ...about([], [[3, 6]]), characters: [7, 9] });
  expect(text && covered && wordsIn(text, covered)).toEqual([[0, 9]]);

  const one = { from: at('minor'), to: at('minor') + 5 };
  const word = coverRows(fieldRows, new Set(fieldRows.slice(0, 1)), one);

  expect(word).toEqual({ ...about([], [[2, 2]]), characters: [11, 16] });
  expect(fields && word && wordsIn(fields, word)).toEqual([[one.from, one.to]]);

  // Between the two values is a key that is not selected.
  const values = { from: at('minor'), to: at('field') + 5 };

  expect(coverRows(fieldRows, new Set(fieldRows.slice(0, 1)), values)).toEqual(about([], [[1, 4]]));
});
