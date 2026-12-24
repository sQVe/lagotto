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

const comment = (lines: readonly string[]) => {
  const covered = { old: [], new: [[1, 1] as const, [3, 3] as const] };
  const quotes = quoteLines({ old: [], new: lines }, covered, 'new', [4, 5]);

  return { id: 'a', path: 'one.ts', text: 'Why?', quotes };
};

it('covers whole lines when code that was partly selected changed places', () => {
  const lines = ['let first = 1;', 'middle();', 'last = 2;'];
  const { characters, was } = placeComment(comment(lines), { old: [], new: lines });

  expect({ characters, was }).toEqual({ characters: [4, 5], was: undefined });

  const swapped = placeComment(comment(lines), { old: [], new: lines.toReversed() });

  expect(swapped).toEqual({
    lines: { old: [], new: [[1, 1] as const, [3, 3] as const] },
    under: 'new',
  });
});
