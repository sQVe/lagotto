import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { checkOut } from '../../core/git/worktrees/checkOut.ts';
import { findNewer, takePushed } from '../../core/git/worktrees/takePushed.ts';
import { ReviewError } from '../../core/review.ts';
import type { AwayBranch, PushedBranch } from '../../core/t3/work.ts';
import type { Openings } from '../openings.ts';

interface Known {
  readonly opening: Pick<Openings, 'allow' | 'repositoryIn'>;
  /** Whether the reader opened a repository. */
  readonly isAdded: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>;
}

type FromGitServices = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;
type FromGit<A> = Effect.Effect<A, ReviewError, FromGitServices>;

/** Gets here what another computer pushed. */
export const awayBranches = ({
  opening,
  isAdded,
}: Known): {
  /** Answers with the folder of the new worktree, which the page can then open. */
  readonly checkOut: (away: AwayBranch) => FromGit<string>;
  /** Finds the commit that a worktree lacks. */
  readonly findNewer: (folder: string, pushed: PushedBranch) => FromGit<string | null>;
  /** Takes in what was pushed to a worktree, before it is read. Answers why it could not. */
  readonly take: (
    folder: string | undefined,
    pushed: PushedBranch | undefined,
  ) => Effect.Effect<{ readonly notTaken?: string }, never, FromGitServices>;
} => ({
  checkOut: Effect.fn('checkOutAway')(function* (away) {
    const { repository } = away;

    if (!(yield* isAdded(repository))) {
      return yield* new ReviewError({ message: 'This project is not in Lagotto.' });
    }

    const folder = yield* checkOut(away);

    opening.allow({ folder, repository });

    return folder;
  }),
  findNewer: Effect.fn('findNewerIn')(function* (folder, pushed) {
    const repository = yield* opening.repositoryIn(folder);

    return repository === undefined
      ? null
      : ((yield* findNewer({ ...pushed, folder, repository })) ?? null);
  }),
  take: Effect.fn('takeIn')(function* (folder, pushed) {
    if (folder === undefined || pushed === undefined) {
      return {};
    }

    const repository = yield* opening.repositoryIn(folder);

    if (repository === undefined) {
      return {};
    }

    return yield* Effect.match(takePushed({ ...pushed, folder, repository }), {
      onSuccess: () => ({}),
      onFailure: ({ message }) => ({ notTaken: message }),
    });
  }),
});
