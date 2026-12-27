import { Clock, Effect, Schema, Semaphore } from 'effect';
import type { FileSystem } from 'effect';

import { ReadingPlace } from './review.ts';
import type { ReviewError } from './review.ts';
import type { Place } from './savedFile/branchFile.ts';
import { savedFormat } from './savedFile/format.ts';
import { changeSaved, readSaved } from './savedFile/savedFile.ts';
import type { SavedFile } from './savedFile/savedFile.ts';

const mostPlaces = 1000;

const LeftReview = Schema.Struct({
  /** The Git folder. */
  repository: Schema.String,
  /** The full name of the branch, or nothing without one. */
  branch: Schema.String,
  /** When the reader was there, in milliseconds. */
  at: Schema.Finite,
  place: ReadingPlace,
});

const LeftReviews = Schema.Struct({ reviews: Schema.Array(LeftReview) });

const isOf =
  ({ repository, branch }: Place) =>
  (review: Place) =>
    review.repository === repository && review.branch === branch;

/** Where the reader left each review. Each host makes one. */
export const savedPlaces = (
  dataFolder: string,
  /** Whether to forget everything new when the host stops. */
  isTrial: boolean,
): {
  readonly remember: (
    review: Place,
    place: ReadingPlace,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
  readonly find: (
    review: Place,
  ) => Effect.Effect<ReadingPlace | undefined, never, FileSystem.FileSystem>;
} => {
  const file: SavedFile<typeof LeftReviews.Type> = {
    folder: dataFolder,
    name: 'places.json',
    format: savedFormat(1, new Map([[1, LeftReviews]])),
    empty: { reviews: [] },
    turn: Semaphore.makeUnsafe(1),
    words: {
      all: 'places in reviews',
      one: 'place',
      many: 'places',
      instead: 'opens reviews at the start',
    },
  };

  let tried: typeof LeftReviews.Type = { reviews: [] };

  const remember = Effect.fn('remember')(function* (
    { repository, branch }: Place,
    place: ReadingPlace,
  ) {
    const left = { repository, branch, at: yield* Clock.currentTimeMillis, place };

    const add = ({ reviews }: typeof LeftReviews.Type) => {
      const isSame = isOf(left);
      const known = reviews.find(isSame);
      const others = reviews.filter((review) => review !== known);
      // Another window can have saved a later one while this one waited.
      const isLater = known === undefined || known.at <= left.at;

      const latest = [isLater ? left : known, ...others].toSorted(
        (one, other) => other.at - one.at,
      );

      return { reviews: latest.slice(0, mostPlaces) };
    };

    if (isTrial) {
      tried = add(tried);
    } else {
      yield* changeSaved(file, add);
    }
  });

  const find = Effect.fn('find')(function* (review: Place) {
    const { saved } = yield* readSaved(file);

    return [...tried.reviews, ...saved.reviews].find(isOf(review))?.place;
  });

  return { remember, find };
};
