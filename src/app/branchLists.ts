import { Clock, Effect, Fiber, Semaphore } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { savedChoices } from '../core/choices/file.ts';
import type { savedComments } from '../core/comments/file.ts';
import type { savedReviews } from '../core/openedReviews.ts';
import { ReviewError } from '../core/review.ts';
import type { ListedBranches } from '../core/review.ts';
import type { OpenReview } from './loadedReviews.ts';
import type { Openings } from './openings.ts';

interface Known {
  readonly opening: Pick<Openings, 'list' | 'hasOpened'>;
  readonly visits: Pick<ReturnType<typeof savedReviews>, 'read'>;
  readonly comments: Pick<ReturnType<typeof savedComments>, 'count'>;
  readonly choices: Pick<ReturnType<typeof savedChoices>, 'hasOpened'>;
}

/** After this, a project that takes long or hangs no longer keeps the next one waiting. */
const longestTurn = '2 seconds';

/** Lists the branches of a repository with what the reader did there. */
export const branchLists = ({
  opening,
  visits,
  comments,
  choices,
}: Known): ((
  repository: string,
  /** The review that is on screen. */
  open: Pick<OpenReview, 'repository' | 'root'> | undefined,
) => Effect.Effect<
  typeof ListedBranches.Type,
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>) => {
  /** Each list runs Git in every worktree, so one for each repository at once would be too much. */
  const listing = Semaphore.makeUnsafe(2);

  const takeTurn = Effect.fnUntraced(function* <A, E, R>(reading: Effect.Effect<A, E, R>) {
    const reader = yield* listing.withPermit(
      Effect.tap(Effect.forkChild(reading), (fiber) =>
        Effect.timeoutOption(Fiber.await(fiber), longestTurn),
      ),
    );

    return yield* Fiber.join(reader);
  });

  /** Git can start programs, so it only runs in repositories that the reader opened. */
  const isAdded = (repository: string) =>
    opening.hasOpened(repository) ? Effect.succeed(true) : choices.hasOpened(repository);

  return Effect.fn('findBranches')(function* (repository, open) {
    if (!(yield* isAdded(repository))) {
      return yield* new ReviewError({ message: 'This project is not in Lagotto.' });
    }

    const { find: findOpened, before: findBefore, foldersOf } = yield* visits.read;
    const before = findBefore(open?.root ?? '')?.repository;

    const reading = opening.list(repository, foldersOf(repository));
    const isAwaited = [open?.repository, before].includes(repository);
    // The reader waits for these, so others must not hold them up.
    const found = yield* isAwaited ? reading : takeTurn(reading);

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

    const now = yield* Clock.currentTimeMillis;

    return { branches, now, ...(before !== undefined && { before }) };
  });
};
