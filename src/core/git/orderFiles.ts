import { byReadingOrder, classify } from '../fileGroups.ts';
import type { Entry, PatchIndex } from './pages.ts';

export type Files = (Entry & ReturnType<typeof classify>)[];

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
