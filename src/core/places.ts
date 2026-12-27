import { Clock, Effect, Schema, Semaphore } from 'effect';
import type { FileSystem } from 'effect';

import { ReadingPlace } from './review.ts';
import type { ReviewError } from './review.ts';
import type { Place } from './savedFile/branchFile.ts';
import { savedFormat } from './savedFile/format.ts';
import { changeSaved, readSaved } from './savedFile/savedFile.ts';
import type { SavedFile } from './savedFile/savedFile.ts';

const version = 3;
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

/** The review that was on screen last. */
const LastReview = Schema.Struct({
  /** The shared Git folder. */
  repository: Schema.String,
  branch: Schema.String,
  folder: Schema.String,
});

/** The window on the desktop, in the pixels of the system. When maximized, what it goes back to. */
const LeftWindow = Schema.Struct({
  x: Schema.Int,
  y: Schema.Int,
  width: Schema.Int,
  height: Schema.Int,
  isMaximized: Schema.Boolean,
});

const LeftReviews = Schema.Struct({
  reviews: Schema.Array(LeftReview),
  last: Schema.optionalKey(LastReview),
  window: Schema.optionalKey(LeftWindow),
});

const LeftReviewsVersion2 = Schema.Struct({
  reviews: Schema.Array(LeftReview),
  last: Schema.optionalKey(LastReview),
});

const LeftReviewsVersion1 = Schema.Struct({ reviews: Schema.Array(LeftReview) });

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
  /** Saves which review to open the next time, unless this is a trial. */
  readonly wentTo: (
    review: typeof LastReview.Type,
  ) => Effect.Effect<void, never, FileSystem.FileSystem>;
  /** The review that was on screen last, or why that is not known. */
  readonly last: Effect.Effect<
    { readonly review?: typeof LastReview.Type; readonly problem?: string },
    never,
    FileSystem.FileSystem
  >;
  /** Saves where the window is, unless this is a trial or the file cannot be used. */
  readonly leaveWindow: (
    window: typeof LeftWindow.Type,
  ) => Effect.Effect<void, never, FileSystem.FileSystem>;
  readonly window: Effect.Effect<typeof LeftWindow.Type | undefined, never, FileSystem.FileSystem>;
} => {
  const file: SavedFile<typeof LeftReviews.Type> = {
    folder: dataFolder,
    name: 'places.json',
    format: savedFormat(
      version,
      new Map<number, Schema.Decoder<typeof LeftReviews.Type>>([
        [1, LeftReviewsVersion1],
        [2, LeftReviewsVersion2],
        [version, LeftReviews],
      ]),
    ),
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

    const add = ({ reviews, ...others }: typeof LeftReviews.Type) => {
      const isSame = isOf(left);
      const known = reviews.find(isSame);
      const earlier = reviews.filter((review) => review !== known);
      // Another window can have saved a later one while this one waited.
      const isLater = known === undefined || known.at <= left.at;

      const latest = [isLater ? left : known, ...earlier].toSorted(
        (one, other) => other.at - one.at,
      );

      return { ...others, reviews: latest.slice(0, mostPlaces) };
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

  const wentTo = (last: typeof LastReview.Type) =>
    isTrial ? Effect.void : Effect.ignore(changeSaved(file, (saved) => ({ ...saved, last })));

  const leaveWindow = Effect.fn('leaveWindow')(function* (window: typeof LeftWindow.Type) {
    // The system also moves a window that opens, so this must not hide what is wrong with the file.
    if (isTrial || (yield* readSaved(file)).problem !== undefined) {
      return;
    }

    yield* Effect.ignore(changeSaved(file, (saved) => ({ ...saved, window })));
  });

  return {
    remember,
    find,
    wentTo,
    last: Effect.map(readSaved(file), ({ saved, problem }) => ({
      ...(saved.last && { review: saved.last }),
      ...(problem !== undefined && { problem }),
    })),
    leaveWindow,
    window: Effect.map(readSaved(file), ({ saved }) => saved.window),
  };
};
