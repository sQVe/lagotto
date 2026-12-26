import { expect, it } from 'vitest';

import { moveKept } from './kept.ts';

const below = (index: number) => ({ index, top: 100 });

const place = {
  index: 1,
  page: 0,
  lines: [],
  isInside: true,
  past: 40,
  rows: [{ text: 'Title', top: 3 }],
  below: [below(2), below(3)],
};

const kept = {
  place,
  picked: 0,
  change: 2,
  rendered: new Map([[1, false]]),
  opened: new Map([0, 1].map((index) => [index, { ranges: [[1, 20] as const], isWhole: false }])),
  openedRows: new Map([0, 1].map((index) => [index, new Set(['Hidden'])])),
};

const before = [{ old: 'a' }, { old: 'b' }];
const oneFurther = (index: number) => (index === 3 ? undefined : index + 1);
const firstOnly = (index: number) => (index === 1 ? undefined : index);

it('moves the place and what was open to the new numbers of the files', () => {
  const after = [{}, { old: 'a' }, { old: 'changed' }];
  const moved = moveKept(kept, before, after, { now: oneFurther, near: oneFurther });

  expect(moved.place).toEqual({ ...place, index: 2, below: [below(3)] });
  expect(moved.picked).toBe(1);
  expect(moved.rendered).toEqual(new Map([[2, false]]));
  // The old version of the other file changed, so its hidden lines are others.
  expect(Array.from(moved.opened.keys())).toEqual([1]);
  expect(Array.from(moved.openedRows.keys())).toEqual([1]);
  expect(moved.sameBase).toEqual(new Set([1]));
});

it('keeps the change that the reader went to only while the diff of its file is the same', () => {
  const versioned = [{ version: 'a' }, { version: 'b' }];
  const places = { now: oneFurther, near: oneFurther };
  const same = moveKept(kept, versioned, [{}, { version: 'a' }], places);
  const other = moveKept(kept, versioned, [{}, { version: 'c' }], places);
  const unknown = moveKept(kept, before, [{}, {}], places);
  // The file stays in the review, but the diff goes on with the next one.
  const left = moveKept(kept, versioned, versioned, { now: firstOnly, near: oneFurther });

  expect(same).toMatchObject({ picked: 1, change: 2 });
  expect(other).toMatchObject({ picked: 1, change: undefined });
  expect(unknown).toMatchObject({ picked: 1, change: undefined });
  expect(left.change).toBeUndefined();
});

it('starts at the next file when the one at the top is gone', () => {
  const moved = moveKept(kept, before, [{ old: 'a' }], { now: firstOnly, near: () => 0 });

  expect(moved.place).toEqual({
    index: 0,
    page: 0,
    lines: [],
    isInside: false,
    past: 0,
    rows: [],
    below: [],
  });

  expect(moved.rendered.size).toBe(0);
});
