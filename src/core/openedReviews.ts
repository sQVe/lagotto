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

/** When the reader last opened each review, saved for every repository. Each host makes one. */
export const savedReviews = (
  dataFolder: string,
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

  const remember = (review: OpenedReview) =>
    changeSaved(file, ({ reviews }) => {
      const key = keyOf(review);
      const known = reviews.find((other) => keyOf(other) === key);
      const others = reviews.filter((other) => other !== known);
      const isLater = known === undefined || known.opened < review.opened;

      const latest = [...others, isLater ? review : known].toSorted(
        (one, other) => other.opened - one.opened,
      );

      return { reviews: latest.slice(0, mostOpened) };
    }).pipe(Effect.ignore);

  const read = Effect.map(readSaved(file), ({ saved }) => {
    const known = new Map(saved.reviews.map((review) => [keyOf(review), review]));

    const latest = saved.reviews.toSorted((one, other) => other.opened - one.opened);

    return {
      latest,
      foldersOf: (repository: string) =>
        latest.filter((visit) => visit.repository === repository).map(({ folder }) => folder),
      find: (asked: Asked) => known.get(keyOf(asked)),
      before: (folder: string) => latest.find((review) => review.folder !== folder),
    };
  });

  return { remember, read };
};
