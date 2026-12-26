import { Buffer } from 'node:buffer';

import { Effect } from 'effect';

import { byReadingOrder, classify } from '../fileGroups.ts';
import { readAttribute } from './attributes/attributes.ts';
import type { Entry, PatchIndex } from './pages/pages.ts';

export type Files = (Entry & ReturnType<typeof classify>)[];

const generatedValues = new Map([
  ['set', true],
  ['true', true],
  ['unset', false],
  ['false', false],
]);

/** Which files the repository says are generated, or not. */
export const readGenerated = Effect.fn('readGenerated')(function* (
  root: string,
  paths: readonly string[],
) {
  const marked = new Map<string, boolean>();

  for (const [path, value] of yield* readAttribute(root, 'linguist-generated', paths)) {
    const isMarked = generatedValues.get(value);

    if (isMarked !== undefined) {
      marked.set(path, isMarked);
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

/** Leaves out of a patch what Git wrote for files that were read again after it. */
export const patchOf = (written: Buffer, files: Files, slices: PatchIndex['slices']): Buffer => {
  const parts: { start: number; end: number }[] = [];

  const ranges = files
    .flatMap(({ first, pages }) => {
      const spans = slices.slice(first, first + pages.length).flatMap((slice) => slice.spans);

      return spans.map(({ offset, size }) => ({ start: offset, end: offset + size }));
    })
    .toSorted((one, other) => one.start - other.start);

  for (const range of ranges) {
    const last = parts.at(-1);

    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      parts.push({ ...range });
    }
  }

  return Buffer.concat(parts.map(({ start, end }) => written.subarray(start, end)));
};
