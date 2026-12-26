import { moveKept } from './kept.ts';
import type { KeptReview, VersionedFile } from './kept.ts';

/** Moves what was kept to where the files are now, and what a filter left out as well. */
export const moveKeptAndLost = (
  kept: Omit<KeptReview, 'sameBase'>,
  before: readonly VersionedFile[],
  after: readonly VersionedFile[],
  {
    now,
    near,
    nearIn,
  }: {
    readonly now: (index: number) => number | undefined;
    /** The closest file that is listed. */
    readonly near: (index: number) => number | undefined;
    /** The closest file of these that is still there, listed or not. */
    readonly nearIn: (order: readonly number[], index: number) => number | undefined;
  },
): KeptReview => {
  const moved = moveKept(kept, before, after, { now, near });
  const { lost } = kept;

  if (!lost) {
    return moved;
  }

  const own = { now, near: (index: number) => nearIn(lost.order, index) };
  const { place, picked } = moveKept({ ...kept, ...lost }, before, after, own);

  return {
    ...moved,
    // A file that only shows because of the filter must not keep the reader from going back.
    picked: kept.picked === undefined ? undefined : moved.picked,
    lost: { place, picked, order: lost.order.flatMap((index) => now(index) ?? []) },
  };
};
