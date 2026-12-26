import { Clock, Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { savedComments } from '../core/comments/file.ts';
import type { savedReviews } from '../core/openedReviews.ts';
import type { ListedBranch, ReviewError } from '../core/review.ts';
import type { Openings } from './openings.ts';

/** Lists the branches of a repository with what the reader did there. */
export const branchLists = ({
  opening,
  visits,
  comments,
}: {
  readonly opening: Pick<Openings, 'list'>;
  readonly visits: Pick<ReturnType<typeof savedReviews>, 'read'>;
  readonly comments: Pick<ReturnType<typeof savedComments>, 'count'>;
}): Effect.Effect<
  { readonly branches: readonly ListedBranch[]; readonly now: number },
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> =>
  Effect.gen(function* () {
    const [{ repository, found }, findOpened] = yield* Effect.all([opening.list, visits.read], {
      concurrency: 'unbounded',
    });

    // Side by side, so that a disk that hangs only takes the time of one.
    const branches = yield* Effect.forEach(
      found,
      Effect.fnUntraced(function* ({ state, place, ...branch }) {
        const visit =
          place && findOpened({ repository, branch: place.branch, folder: branch.folder });

        const seen = visit && { at: visit.opened, isOutdated: visit.state !== state };
        const written = place ? yield* comments.count(place) : 0;

        return { ...branch, comments: written, ...(seen && { seen }) };
      }),
      { concurrency: 'unbounded' },
    );

    return { branches, now: yield* Clock.currentTimeMillis };
  });
