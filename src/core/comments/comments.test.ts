import { expect, it } from 'vitest';

import { placeComment } from './comments.ts';
import { quoteLines } from './quotes.ts';

const file = ['one();', 'two();', 'let first = 1;', 'three();', 'four();'];
const versions = { old: file, new: [...file, 'five();', 'last = 2;', 'six();'] };
const covered = { old: [[2, 2] as const], new: [[3, 3] as const, [7, 7] as const] };

const about = (lines: { readonly old: typeof covered.old; readonly new: typeof covered.new }) => ({
  id: 'a',
  path: 'one.ts',
  text: 'Why?',
  quotes: quoteLines(versions, lines, 'new'),
});

it('shows a comment at all of its lines, under the last ones', () => {
  expect(placeComment(about(covered), versions)).toEqual({ lines: covered, under: 'new' });
});

it('shows a comment at its first lines when the file cannot be read', () => {
  expect(placeComment(about(covered), undefined)).toEqual({ lines: covered, under: 'new' });
});

it('says what all of the code was when some of it changed', () => {
  const changed = { ...versions, new: versions.new.with(6, 'last = 3;') };

  expect(placeComment(about(covered), changed)).toEqual({
    lines: covered,
    under: 'new',
    was: ['two();', 'let first = 1;', 'last = 2;'],
  });
});

it('shows a comment at the old lines of a file that was deleted since', () => {
  const comment = about({ old: [], new: [[3, 3]] });

  expect(placeComment(comment, { old: file, new: [] })).toEqual({
    lines: { old: [[3, 3]], new: [] },
    under: 'old',
    was: ['let first = 1;'],
  });
});

it('follows its lines in the file when only the base has other lines', () => {
  const [, ...others] = file;
  const base = { ...versions, old: others.filter((line) => line !== 'two();') };

  expect(placeComment(about(covered), base)).toEqual({
    lines: { ...covered, old: [] },
    under: 'new',
  });
});

const comment = (lines: readonly string[]) => {
  const parts = { old: [], new: [[3, 3] as const, [9, 9] as const] };
  const quotes = quoteLines({ old: [], new: lines }, parts, 'new', [4, 5]);

  return { id: 'a', path: 'one.ts', text: 'Why?', quotes };
};

it('covers whole lines when code that was partly selected changed places', () => {
  const first = ['one();', 'two();', 'let first = 1;', 'three();', 'four();'];
  const last = ['five();', 'six();', 'last = 2;', 'seven();', 'eight();'];
  const lines = [...first, 'middle();', ...last];
  const { characters, was } = placeComment(comment(lines), { old: [], new: lines });

  expect({ characters, was }).toEqual({ characters: [4, 5], was: undefined });

  const moved = [...last, 'middle();', ...first];
  const swapped = placeComment(comment(lines), { old: [], new: moved });

  expect(swapped).toEqual({
    lines: { old: [], new: [[3, 3] as const, [9, 9] as const] },
    under: 'new',
  });
});
