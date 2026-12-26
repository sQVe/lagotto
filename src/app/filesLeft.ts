import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { savedChoices } from '../core/choices/file.ts';
import { hiddenFiles } from '../core/hiddenFiles.ts';
import type { ReviewError } from '../core/review.ts';
import type { savedViewed } from '../core/viewed/file.ts';
import type { OpenReview } from './loadedReviews.ts';
import type { Openings } from './openings.ts';
import { compareMarks } from './reviewMarks.ts';

/** Counts the files in a worktree that the reader still has to view. */
export const filesLeft = ({
  opening,
  viewed,
  choices,
}: {
  readonly opening: Pick<Openings, 'openFolder'>;
  readonly viewed: Pick<ReturnType<typeof savedViewed>, 'read'>;
  readonly choices: Pick<ReturnType<typeof savedChoices>, 'read'>;
}): ((
  folder: string,
) => Effect.Effect<
  number,
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>) => {
  /** The base that the reader chose for a branch, which decides what files a review of it has. */
  const readChosenBase = (place: OpenReview['place']) =>
    Effect.map(viewed.read(place), ({ base }) => base);

  return Effect.fn('countLeft')(function* (folder: string) {
    const { review } = yield* opening.openFolder(folder, readChosenBase);

    const [saved, { choices: chosen }] = yield* Effect.all([
      viewed.read(review.place),
      choices.read(review.repository),
    ]);

    const { marks } = yield* compareMarks(review, saved);
    const cleared = marks.cleared.filter(({ changed }) => !changed).map(({ index }) => index);
    const hidden = hiddenFiles({ review, choices: chosen, passed: [] }).keys();
    const done = new Set([...marks.viewed, ...cleared, ...hidden]);

    return review.files.length - done.size;
  }, Effect.scoped);
};
