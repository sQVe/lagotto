import { expect, it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { test } from 'vitest';

import { parseDiff } from './parseDiff.ts';

const split = {
  layout: 'split',
  columns: 80,
  heights: (lines: readonly string[], columns: number) =>
    lines.map((text) => Math.ceil(text.trimEnd().length / columns)),
} as const;

const note = '\\ No newline at end of file\n';
const file = { path: 'a.ts', label: 'a.ts', kind: 'edited', additions: 0, deletions: 0, first: 0 };

const parse = (hunk: string) =>
  parseDiff({ file: { ...file, pages: [] }, page: 0 }, `@@ -1,9 +1,9 @@\n${hunk}`, 0, split);

test.for([
  ['removed lines after it', ` a\n b\n${note}-c\n-d\n`, ['a\n', 'b\n', 'c\n', 'd\n']],
  ['an old version that also lacks it', ` a\n${note}-b\n-c\n${note}`, ['a\n', 'b\n', 'c']],
  ['nothing after it', ` a\n b\n${note}`, ['a\n', 'b']],
] as const)(
  'keeps the old lines apart below a note about a missing final newline, with %s',
  ([, hunk, old]) => {
    const diff = parse(hunk);

    expect(diff?.deletionLines).toEqual(old);
    expect(diff?.deletionCharacterCount).toBe(old.join('').length);
  },
);

test.for([
  ['goes on after the new one ends', ` a\n b\n${note}-c\n-d\n`, false],
  ['goes on and lacks it too', ` a\n${note}-b\n-c\n${note}`, true],
  ['ends with the new one', ` a\n b\n${note}`, true],
  ['alone lacks it', ` a\n-b\n${note}`, true],
] as const)(
  'says that the old version has no final newline only when it lacks one: it %s',
  ([, hunk, isMissing]) => {
    expect(parse(hunk)?.hunks[0]?.noEOFCRDeletions).toBe(isMissing);
  },
);

test('keeps the old newline when removed lines follow on the next page', () => {
  const block = { file: { ...file, pages: [97, 1] }, page: 0 };
  const diff = parseDiff(block, '@@ -1,96 +1,96 @@\n' + ' a\n'.repeat(96) + note, 0, split);

  expect(diff?.hunks[0]).toMatchObject({ noEOFCRDeletions: false, noEOFCRAdditions: true });
  expect(diff?.deletionLines.at(-1)).toBe('a\n');
  expect(diff?.deletionCharacterCount).toBe(192);
});

const line = Schema.Struct({
  text: Schema.Literals(['a', ' b', '\\', '-', '+c']),
  kind: Schema.Literals([' ', '-', '+']),
});

const withoutEnd = (lines: readonly string[] = []) => lines.join('').replace(/\n$/u, '');

it.effect.prop(
  'reads each line of both versions as Git wrote it, wherever a version ends',
  [Schema.NonEmptyArray(line), Schema.Boolean, Schema.Boolean],
  ([lines, oldEnds, newEnds]) =>
    Effect.sync(() => {
      const lastOld = lines.findLastIndex(({ kind }) => kind !== '+');
      const lastNew = lines.findLastIndex(({ kind }) => kind !== '-');
      const openNew = newEnds ? -1 : lastNew;
      // Git says it about an unchanged line only when the new version ends there.
      const openOld = oldEnds || lines[lastOld]?.kind === ' ' ? -1 : lastOld;

      const hunk = lines.map(({ text, kind }, index) => {
        const isOpen = index === openOld || index === openNew;

        return kind + text + '\n' + (isOpen ? note : '');
      });

      const version = (other: string) => {
        const its = lines.filter(({ kind }) => kind !== other).map(({ text }) => text);

        return its.join('\n');
      };

      const diff = parse(hunk.join(''));

      expect(withoutEnd(diff?.deletionLines)).toBe(version('+'));
      expect(withoutEnd(diff?.additionLines)).toBe(version('-'));
    }),
);

test('keeps each character of a line in its place when HTML would drop the empty bytes', () => {
  const source = 'key\0value\0new words';
  const [drawn = ''] = parse(`-old\n+${source}\n`)?.additionLines ?? [];

  expect(drawn).not.toContain('\0');
  expect(drawn.indexOf('words')).toBe(source.indexOf('words'));
});

const pairs = (
  removed: string[],
  added: string[],
  layout: 'split' | 'unified' = 'split',
  columns = 80,
) => {
  const patch = [
    `@@ -1,${removed.length} +1,${added.length} @@`,
    ...removed.map((text) => '-' + text),
    ...added.map((text) => '+' + text),
    '',
  ].join('\n');

  const block = { file: { ...file, pages: [] }, page: 0 };
  const diff = parseDiff(block, patch, 0, { layout, columns, heights: split.heights });

  return diff?.hunks[0]?.hunkContent.map((part) =>
    part.type === 'change' ? [part.deletions, part.additions] : [],
  );
};

const oldLines = ['const subtotal = cart.total()', 'const tax = cart.tax()'];

const newLines = [
  'const subtotal = cart.total(items)',
  'applyDiscount()',
  'const tax = cart.tax(region)',
];

test('leaves room for an insertion between two edits in either direction', () => {
  expect(pairs(oldLines, newLines)).toEqual([
    [1, 1],
    [0, 1],
    [1, 1],
  ]);

  expect(pairs(newLines, oldLines)).toEqual([
    [1, 1],
    [1, 0],
    [1, 1],
  ]);

  expect(pairs(oldLines, newLines, 'unified')).toEqual([[2, 3]]);
});

test.for([
  ['two equally good partners', ['load red box'], ['box red one', 'box red two']],
  ['only punctuation in common', ['call(a, b);'], ['other();', 'read(c, d);']],
  ['too few shared words', ['one two three'], ['extra', 'three two four five']],
  [
    'a match that needs another row',
    ['one two three', 'four five six'],
    ['extra', 'more', 'three two one'],
  ],
  [
    'a match that would reverse the lines',
    ['one two three', 'four five six'],
    ['extra', 'six five four', 'three two one'],
  ],
] as const)('keeps the original rows for %s', ([, old, next]) => {
  expect(pairs([...old], [...next])).toEqual([[old.length, next.length]]);
});

test('counts repeated words up to their occurrences on both sides at the six in ten boundary', () => {
  expect(pairs(['röd röd blå gul grön'], ['other', 'blå röd röd vit svart'])).toEqual([
    [0, 1],
    [1, 1],
  ]);

  expect(pairs(['röd röd blå gul grön'], ['other', 'blå röd vit vit svart'])).toEqual([[1, 2]]);
});

test('keeps lines together when the new pairing would add a wrapped row', () => {
  expect(
    pairs(
      oldLines,
      ['const subtotal = cart.total(items)', 'applyDiscount()', 'tax cart tax'],
      'split',
      12,
    ),
  ).toEqual([[2, 3]]);
});

test('pairs wrapped edits when the insertion and the edit already occupy enough rows', () => {
  const tax = 'const tax = cart.tax("' + 'x'.repeat(65) + '"';
  const old = ['const subtotal = cart.total();', tax + ');'];

  const next = [
    'const subtotal = cart.total(items);',
    'discount("' + 'y'.repeat(76) + '");',
    tax + ', region);',
  ];

  expect(pairs(old, next)).toEqual([
    [1, 1],
    [0, 1],
    [1, 1],
  ]);

  expect(pairs(next, old)).toEqual([
    [1, 1],
    [1, 0],
    [1, 1],
  ]);
});

test('keeps the original rows when two old lines tie for the same new line', () => {
  expect(
    pairs(['one two red', 'one two blue'], ['red one apple', 'extra', 'two one green']),
  ).toEqual([[2, 3]]);
});

test('reserves only four digits when the last visible line is 9999', () => {
  const block = { file: { ...file, pages: [] }, page: 0 };

  const patch = [
    '@@ -9997,2 +9997,3 @@',
    '-const subtotal = cart.total();',
    '-const tax = cart.tax(' + 'x'.repeat(60) + ');',
    '+const subtotal = cart.total(items);',
    '+discount(' + 'z'.repeat(76) + ');',
    '+const tax = cart.tax(' + 'y'.repeat(57) + ');',
    '',
  ].join('\n');

  expect(parseDiff(block, patch, 0, split)?.hunks[0]?.hunkContent).toHaveLength(1);
});
