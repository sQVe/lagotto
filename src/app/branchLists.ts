import { Clock, Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { savedReviews } from '../core/openedReviews.ts';
import type { ListedBranch, ReviewError } from '../core/review.ts';
import type { Openings } from './openings.ts';

/** Lists the branches of a repository with what the reader did there. */
export const branchLists = ({
  opening,
  visits,
}: {
  readonly opening: Pick<Openings, 'list'>;
  readonly visits: Pick<ReturnType<typeof savedReviews>, 'read'>;
}): Effect.Effect<
  { readonly branches: readonly ListedBranch[]; readonly now: number },
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> =>
  Effect.gen(function* () {
    const [{ repository, found }, findOpened] = yield* Effect.all([opening.list, visits.read], {
      concurrency: 'unbounded',
    });

    const branches: ListedBranch[] = [];

    for (const { state, ...branch } of found) {
      const visit = findOpened(repository, branch);
      const seen = visit && { at: visit.opened, isOutdated: visit.state !== state };

      branches.push({ ...branch, ...(seen && { seen }) });
    }

    return { branches, now: yield* Clock.currentTimeMillis };
  });
