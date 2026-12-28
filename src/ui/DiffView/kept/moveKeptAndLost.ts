import { moveKept } from './kept.ts';
import type { KeptLost, KeptReview, SeenReview, VersionedFile } from './kept.ts';

/** Moves what was kept to where the files are now, and what a filter left out as well. */
export const moveKeptAndLost = (
  kept: SeenReview,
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
  const { lost, alone = [] } = kept;

  const moveLost = (left: KeptLost): KeptLost => {
    const own = { now, near: (index: number) => nearIn(left.order, index) };

    const { place, picked } = moveKept(
      { ...kept, ...left, reached: undefined },
      before,
      after,
      own,
    );

    return { place, picked, order: left.order.flatMap((index) => now(index) ?? []) };
  };

  const all = { ...moved, alone: alone.map(moveLost) };

  if (!lost) {
    return all;
  }

  return {
    ...all,
    // A file that only shows because of the filter must not keep the reader from going back.
    picked: kept.picked === undefined ? undefined : moved.picked,
    lost: moveLost(lost),
  };
};
