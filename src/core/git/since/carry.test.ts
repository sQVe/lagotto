import { Buffer } from 'node:buffer';

import { expect, it } from 'vitest';

import type { Lines } from '../../lineRanges.ts';
import { commentSince, linesInWhole, linesLeft, viewedEdits, viewedSince } from './carry.ts';
import { lineMap } from './lineMap.ts';

// The earlier version had two lines added after line 10 of the base, and line 20 taken out.
const map = lineMap([
  Buffer.from('@@ -10,0 +11,2 @@\n+a\n+b\n'),
  Buffer.from('@@ -20 +21,0 @@\n-c\n'),
]);

const file = {
  whole: {
    old: [
      [20, 20],
      [30, 31],
    ],
    new: [
      [11, 12],
      [40, 41],
    ],
  },
  since: {
    old: [[31, 32]],
    new: [
      [12, 12],
      [50, 50],
    ],
  },
  map,
} satisfies { whole: Lines; since: Lines; map: typeof map };

it('finds the place of a line, or of the one above it', () => {
  const start = lineMap([Buffer.from('@@ -1,2 +0,0 @@\n-a\n-b\n')]);

  expect([10, 11, 20, 21].map(map.nearest)).toEqual([10, 13, 21, 22]);
  expect([1, 2, 3].map(start.nearest)).toEqual([1, 1, 1]);
});

it('marks the same lines in the whole review, and only those', () => {
  expect(linesInWhole(file, file.since)).toEqual({ old: [[30, 31]], new: [[12, 12]] });

  expect(linesInWhole({ ...file, map: undefined }, file.since)).toEqual({
    old: [],
    new: [[12, 12]],
  });
});

it('shows what is viewed in the whole review, and what was seen here', () => {
  const viewed = viewedSince(file, { old: [[30, 30]], new: [[1, 99]] });

  expect(viewed).toEqual({ old: [[31, 31]], new: [[12, 12]] });
  expect(linesLeft(file.since, viewed)).toBe(2);

  const seen = viewedSince(file, { old: [], new: [] }, { old: [[32, 32]], new: [[50, 50]] });

  expect(seen).toEqual({ old: [[32, 32]], new: [[50, 50]] });
});

const comment = { kind: 'lines', id: 'a', index: 3, text: 'Why?' } as const;
const gone = { near: { old: [], new: [[7, 7]] }, code: ['c'] } as const;

it('keeps a comment at its lines of the new version', () => {
  const lines = { old: [], new: [[11, 12]] } as const;
  const cut = { ...comment, lines, under: 'new', characters: [1, 4] } as const;

  expect(commentSince(cut, file, gone)).toEqual(cut);
});

it('moves a comment on removed lines with them', () => {
  const lines = { old: [[30, 30]], new: [] } as const;
  const moved = { old: [[31, 31]], new: [] };

  expect(commentSince({ ...comment, lines, under: 'old' }, file, gone)).toEqual({
    ...comment,
    lines: moved,
    under: 'old',
  });
});

it('puts a comment on lines that were gone by then where they were', () => {
  const only = { ...comment, lines: { old: [[20, 20]], new: [] }, under: 'old' } as const;
  const both = { ...comment, lines: { old: [[20, 20]], new: [[11, 11]] }, under: 'old' } as const;

  expect(commentSince(only, file, gone)).toEqual({
    ...comment,
    lines: { old: [], new: [[7, 7]] },
    under: 'new',
    was: ['c'],
  });

  expect(commentSince(both, file, gone)).toEqual({
    ...comment,
    lines: { old: [], new: [[11, 11]] },
    under: 'new',
  });
});

it('knows which edits of the comparison the whole review shows too', () => {
  const edited: Lines = {
    old: [
      [5, 6],
      [12, 12],
      [30, 30],
    ],
    new: [
      [5, 5],
      [20, 21],
      [40, 40],
    ],
  };

  // The second edit only removes and the third only adds, so neither goes with the other.
  const whole: Lines = {
    old: [],
    new: [
      [5, 5],
      [21, 21],
    ],
  };

  const both = { whole, since: edited, map };
  const partly: Lines = { old: [], new: [[21, 21]] };

  expect(viewedEdits(both, edited, partly)).toEqual({ old: [], new: [[20, 21]] });

  expect(viewedEdits(both, edited, whole)).toEqual({
    old: [[5, 6]],
    new: [
      [5, 5],
      [20, 21],
    ],
  });
});
