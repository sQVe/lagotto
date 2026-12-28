import { expect, test } from 'vitest';

import { placeToOpen, placeToSave } from './readingPlace.ts';

const files = ['a.ts', 'b.ts', 'c.ts'].map((path) => ({ path, status: 'M', old: 'old ' + path }));

const lineAt = (number: number, text = 'line ' + number) => ({
  side: 'right' as const,
  number,
  text,
  isChanged: true,
  offset: 0,
  top: number * 20,
  start: number * 20,
});

const place = {
  index: 1,
  isInside: true,
  past: 300,
  page: 2,
  lines: [lineAt(1), lineAt(2)],
  rows: [],
  below: [{ index: 2, top: 90 }],
};

const saved = placeToSave({ place, picked: 2 }, files);

test('finds the same lines and files again when files were added above', () => {
  const now = [{ path: 'Z.ts', status: 'A' }, ...files];
  const opened = saved && placeToOpen(saved, now, [0, 1, 2, 3], 0);

  expect(opened?.place).toEqual({ ...place, index: 2, below: [{ index: 3, top: 90 }] });
  expect(opened?.picked).toBe(3);
  expect(opened?.sameBase).toEqual(new Set([2, 3]));
});

test('starts at the closest file when the one at the top is gone', () => {
  const opened =
    saved &&
    placeToOpen(
      saved,
      [files[0], files[2]].flatMap((file) => file ?? []),
      [0, 1],
      1,
    );

  expect(opened?.place).toMatchObject({ index: 1, isInside: false, lines: [] });
});

test('saves a small part of a long screen, without very long lines', () => {
  const lines = [
    lineAt(0, 'x'.repeat(5000)),
    ...Array.from({ length: 200 }, (_, n) => lineAt(n + 1)),
  ];

  const small = placeToSave(
    { place: { ...place, lines, page: Infinity }, picked: undefined },
    files,
  );

  expect(small?.lines[0]).toEqual(lineAt(1));
  expect(small?.lines.length).toBeLessThan(30);
  expect(small?.page).toBe(0);
});

test('goes back to the file reached by scrolling when it started below the top', () => {
  const reached = placeToSave({ place, picked: undefined, reached: 2 }, files);

  expect(reached && placeToOpen(reached, files, [0, 1, 2], 0).picked).toBe(2);
});
