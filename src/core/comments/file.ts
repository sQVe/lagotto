import { Effect, Semaphore } from 'effect';
import type { FileSystem } from 'effect';

import type { ConfirmedComment, ReviewError } from '../review.ts';
import { branchFile } from '../savedFile/branchFile.ts';
import type { Place } from '../savedFile/branchFile.ts';
import { changeSaved, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import { changeComments, commentsFormat } from './comments.ts';
import type { Change, SavedComments } from './comments.ts';

/** The comments, saved for each repository and branch. Each host makes one. */
export const savedComments = (
  dataFolder: string,
): {
  readonly open: (
    place: Place,
  ) => Effect.Effect<
    { readonly saved: SavedComments; readonly problem?: string },
    never,
    FileSystem.FileSystem
  >;
  /** How many there are, or none when the file cannot be read. */
  readonly count: (place: Place) => Effect.Effect<number, never, FileSystem.FileSystem>;
  readonly save: (
    place: Place,
    changes: readonly Change[],
  ) => Effect.Effect<readonly (typeof ConfirmedComment.Type)[], ReviewError, FileSystem.FileSystem>;
} => {
  const turn = Semaphore.makeUnsafe(1);
  /**
   * The ids of all comments that a save found or changed, in the order they were written. A deleted
   * comment that comes back after a restart goes last.
   */
  let order: string[] = [];

  const fileOf = (place: Place): SavedFile<SavedComments> => ({
    folder: dataFolder + '/comments',
    name: branchFile(place),
    format: commentsFormat,
    empty: { comments: [] },
    turn,
    isIrreplaceable: true,
    words: {
      all: 'comments',
      one: 'comment',
      many: 'comments',
      instead: 'shows none of them',
    },
  });

  return {
    open: (place) => readSaved(fileOf(place)),
    // The list of branches counts many files, so these neither wait for each other nor hold up a save.
    count: (place) =>
      readSaved({ ...fileOf(place), turn: Semaphore.makeUnsafe(1) }).pipe(
        Effect.map(({ saved }) => saved.comments.length),
      ),
    save: (place, changes) =>
      Effect.gen(function* () {
        let confirmed: readonly (typeof ConfirmedComment.Type)[] = [];

        yield* changeSaved(fileOf(place), (saved) => {
          const ids = [...saved.comments, ...changes].map(({ id }) => id);

          order = Array.from(new Set([...order, ...ids]));

          const result = changeComments(saved, changes, order);

          confirmed = result.confirmed;

          return result.saved;
        });

        return confirmed;
      }),
  };
};
