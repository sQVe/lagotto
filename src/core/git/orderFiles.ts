import { Effect } from 'effect';

import { byReadingOrder, classify } from '../fileGroups.ts';
import { ReviewError } from '../review.ts';
import type { Entry, PatchIndex } from './pages.ts';
import { execute } from './run.ts';

export type Files = (Entry & ReturnType<typeof classify>)[];

const generatedAttribute = 'linguist-generated';

const generatedValues = new Map([
  ['set', true],
  ['true', true],
  ['unset', false],
  ['false', false],
]);

const attributeFields = 3;

/** Which files the repository says are generated, or not. */
export const readGenerated = Effect.fn('readGenerated')(function* (root: string, paths: string[]) {
  const marked = new Map<string, boolean>();

  if (paths.length === 0) {
    return marked;
  }

  const result = yield* execute(
    root,
    ['check-attr', '-z', '--stdin', generatedAttribute],
    paths.join('\0') + '\0',
  );

  if (result.code !== 0) {
    return yield* new ReviewError({ message: 'Git could not read the file attributes.' });
  }

  // Each record is the path, the attribute and its value.
  const fields = result.output.split('\0');

  for (let index = 0; index + 2 < fields.length; index += attributeFields) {
    const value = generatedValues.get(fields[index + 2] ?? '');

    if (value !== undefined) {
      marked.set(fields[index] ?? '', value);
    }
  }

  return marked;
});

// Selecting and copying across files relies on page numbers that rise down the screen.
export const orderFiles = (
  index: PatchIndex,
  marked: ReadonlyMap<string, boolean>,
): { files: Files; slices: PatchIndex['slices'] } => {
  const slices: PatchIndex['slices'] = [];

  const take = ({ first, pages }: { first: number; pages: readonly number[] }) => {
    const start = slices.length;

    for (const slice of index.slices.slice(first, first + pages.length)) {
      slices.push(slice);
    }

    return start;
  };

  const files = index.files
    .map((file) => ({ ...file, ...classify(file.path, marked.get(file.path)) }))
    .toSorted(byReadingOrder);

  for (const file of files) {
    file.first = take(file);
  }

  for (const file of files) {
    if (file.unified) {
      file.unified = { ...file.unified, first: take(file.unified) };
    }
  }

  return { files, slices };
};
