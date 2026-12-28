import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { checkOut } from '../../core/git/worktrees/checkOut.ts';
import { ReviewError } from '../../core/review.ts';
import type { AwayBranch } from '../../core/t3/work.ts';
import type { Openings } from '../openings.ts';

interface Known {
  readonly opening: Pick<Openings, 'allow'>;
  /** Whether the reader opened a repository. */
  readonly isAdded: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>;
}

/** Gets the branches here that another computer pushed. */
export const awayBranches = ({
  opening,
  isAdded,
}: Known): {
  /** Answers with the folder of the new worktree, which the page can then open. */
  readonly checkOut: (
    away: AwayBranch,
  ) => Effect.Effect<
    string,
    ReviewError,
    FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
  >;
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
});
