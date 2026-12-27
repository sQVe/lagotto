import { Effect, Schema, Semaphore } from 'effect';
import type { FileSystem } from 'effect';

import { savedFormat } from './savedFile/format.ts';
import { changeSaved, readSaved } from './savedFile/savedFile.ts';
import type { SavedFile } from './savedFile/savedFile.ts';

type Asked = Pick<OpenedReview, 'repository' | 'branch' | 'folder'>;

const mostOpened = 1000;

const OpenedReview = Schema.Struct({
  /** The shared Git folder. */
  repository: Schema.String,
  /** The full name of the branch, or nothing without one. */
  branch: Schema.String,
  folder: Schema.String,
  /** When it was last read, in milliseconds. */
  opened: Schema.Finite,
  /** What the worktree held then, to tell whether it changed since. */
  state: Schema.String,
});

type OpenedReview = typeof OpenedReview.Type;

const OpenedReviews = Schema.Struct({ reviews: Schema.Array(OpenedReview) });

/** A branch is the same review in every folder. Without one, the folder is all there is. */
const keyOf = ({
  repository,
  branch,
  folder,
}: Pick<OpenedReview, 'repository' | 'branch' | 'folder'>) => {
  const place = branch === '' ? folder : branch;

  return repository + '\n' + place;
};

const sortLatest = (reviews: readonly OpenedReview[]) =>
  reviews.toSorted((one, other) => other.opened - one.opened);

const add = (reviews: readonly OpenedReview[], review: OpenedReview): readonly OpenedReview[] => {
  const key = keyOf(review);
  const known = reviews.find((other) => keyOf(other) === key);
  const others = reviews.filter((other) => other !== known);
  const later = known === undefined || known.opened < review.opened ? review : known;

  return sortLatest([...others, later]);
};

/** When the reader last opened each review, saved for every repository. Each host makes one. */
export const savedReviews = (
  dataFolder: string,
  /** Whether to forget everything new when the host stops. */
  isTrial: boolean,
): {
  readonly remember: (review: OpenedReview) => Effect.Effect<void, never, FileSystem.FileSystem>;
  readonly read: Effect.Effect<
    {
      /** The one that was opened last comes first. */
      readonly latest: readonly OpenedReview[];
      readonly foldersOf: (repository: string) => readonly string[];
      /** Finds how a branch was last opened, or nothing when it never was. */
      readonly find: (asked: Asked) => OpenedReview | undefined;
      /** The one that was opened last, apart from the one in a folder. */
      readonly before: (folder: string) => OpenedReview | undefined;
      /** Why nothing is known. */
      readonly problem?: string;
    },
    never,
    FileSystem.FileSystem
  >;
} => {
  const file: SavedFile<typeof OpenedReviews.Type> = {
    folder: dataFolder,
    name: 'opened.json',
    format: savedFormat(1, new Map([[1, OpenedReviews]])),
    empty: { reviews: [] },
    turn: Semaphore.makeUnsafe(1),
    words: {
      all: 'opened branches',
      one: 'opened branch',
      many: 'opened branches',
      instead: 'shows none as opened',
    },
  };

  let tried: readonly OpenedReview[] = [];

  const remember = (review: OpenedReview) => {
    if (isTrial) {
      return Effect.sync(() => {
        tried = add(tried, review);
      });
    }

    return changeSaved(file, ({ reviews }) => ({
      reviews: add(reviews, review).slice(0, mostOpened),
    })).pipe(Effect.ignore);
  };

  const read = Effect.map(readSaved(file), ({ saved, problem }) => {
    const latest = tried.reduce(add, sortLatest(saved.reviews));
    const known = new Map(latest.map((review) => [keyOf(review), review]));

    return {
      ...(problem !== undefined && { problem }),
      latest,
      foldersOf: (repository: string) =>
        latest.filter((visit) => visit.repository === repository).map(({ folder }) => folder),
      find: (asked: Asked) => known.get(keyOf(asked)),
      before: (folder: string) => latest.find((review) => review.folder !== folder),
    };
  });

  return { remember, read };
};
