import { expect, test } from 'vitest';

import { fileLeft } from './fileLeft.ts';
import { nothingKept } from './kept.ts';
import type { KeptReview } from './kept.ts';

const file = (path: string) => ({ path, status: 'M' });
const whole = { files: [file('a.ts'), file('b.ts')] };
const edits = { files: [file('b.ts')] };

const at = (index: number, own: Partial<KeptReview> = {}): KeptReview => ({
  ...nothingKept,
  place: { index, isInside: true, past: 400, page: 2, lines: [], rows: [], below: [] },
  picked: index,
  rendered: new Map([[index, true]]),
  ...own,
});

test('goes back to the place in a file that the version between lacked', () => {
  const left = fileLeft();

  left.leave(whole, at(0), edits);
  left.leave(edits, at(0), { ...whole, startsAt: 0 });

  const back = left.backTo({ ...whole, startsAt: 0 }, at(1, { rendered: new Map() }));

  expect(back).toMatchObject({ place: { index: 0, past: 400, page: 2 }, picked: 0 });
  expect(back?.rendered).toEqual(new Map([[0, true]]));
});

test('keeps the place while the file between is one that only the edits have', () => {
  const left = fileLeft();
  const added = { files: [{ path: 'new.ts', status: 'A' }] };
  const untracked = { files: [...whole.files, { path: 'new.ts', status: '?' }], startsAt: 0 };

  left.leave(untracked, at(0), added);
  left.leave(added, at(0), untracked);

  expect(left.backTo(untracked, at(2))).toMatchObject({ place: { index: 0, past: 400 } });
});

test('remembers the next place once the first file has edits too', () => {
  const left = fileLeft();
  const later = { files: [file('a.ts')], startsAt: 0 };

  left.leave(whole, at(0), edits);
  left.leave(edits, at(0), { ...whole, startsAt: 0 });
  left.leave(whole, at(1), later);

  expect(left.backTo(later, at(0))).toBeUndefined();
  expect(left.backTo({ ...whole, startsAt: 1 }, at(0))).toMatchObject({ place: { index: 1 } });
});

test('forgets the place when the reader went elsewhere, or the file has another diff', () => {
  const left = fileLeft();
  const back = { ...whole, startsAt: 0 };
  const other = { files: [{ ...file('a.ts'), old: 'other' }, file('b.ts')], startsAt: 0 };

  left.leave(whole, at(0), edits);
  expect(left.backTo(other, at(1))).toBeUndefined();
  expect(left.backTo(back, at(1))).toBeDefined();
  left.leave(edits, at(0), whole);
  expect(left.backTo(back, at(1))).toBeUndefined();
});

test('goes nowhere when the version starts elsewhere, or the reader had picked a file below', () => {
  const left = fileLeft();

  left.leave(whole, at(0), edits);
  expect(left.backTo(whole, at(1))).toBeUndefined();
  expect(left.backTo({ ...whole, startsAt: 1 }, at(1))).toBeUndefined();
  left.leave(whole, at(0, { picked: 1 }), edits);
  expect(left.backTo({ ...whole, startsAt: 0 }, at(1))).toBeUndefined();
});

test('keeps the place while loads bring other edits', () => {
  const left = fileLeft();
  const back = { ...whole, startsAt: 0 };

  left.leave(whole, at(0), edits);
  left.leave(edits, at(0), { files: [file('c.ts')], takesClosest: true });
  left.leave({ files: [file('c.ts')] }, at(0), { ...edits, takesClosest: true });
  left.leave(edits, at(0), back);
  expect(left.backTo(back, at(1))).toMatchObject({ place: { index: 0, past: 400 } });
});
