import { Effect, Option } from 'effect';
import type { FileSystem, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readReview } from '../core/git/git.ts';
import type { AskBase } from '../core/git/git.ts';
import {
  isStillIn,
  listBranches,
  listFolders,
  readState,
} from '../core/git/worktrees/worktrees.ts';
import { ReviewError } from '../core/review.ts';

type OpenReview = Effect.Success<ReturnType<typeof readReview>>;

type Services = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;

/** Reads a review, and what its worktree held just before. */
export type Reading = Effect.Effect<
  { readonly review: OpenReview; readonly held: string },
  ReviewError,
  Services | Scope.Scope
>;

export interface Openings {
  /** Goes back to the first worktree only when the last one is gone, and not when it has a problem. */
  readonly openLast: (ask: AskBase) => Reading;
  readonly openFolder: (folder: string, ask: AskBase) => Reading;
  /** Remembers a review that the page got. */
  readonly wentTo: (review: Pick<OpenReview, 'root' | 'repository'>) => void;
  /** Lists the branches of the repository, once a review of it was read. */
  readonly list: Effect.Effect<
    {
      readonly repository: string;
      readonly found: Effect.Success<ReturnType<typeof listBranches>>;
    },
    ReviewError,
    Services
  >;
}

const goneFrom = (folder: string) =>
  new ReviewError({ message: 'There is no worktree in ' + folder + ' any more.' });

/** Reads a review and what its worktree held just before, so that later changes count as new. */
const readHeld = Effect.fn('readHeld')(function* (folder: string, ask: AskBase) {
  const before = yield* Effect.option(readState(folder));
  const review = yield* readReview(folder, ask);
  const held = review.root === folder ? before : yield* Effect.option(readState(review.root));

  return { review, held: Option.getOrElse(held, () => '') };
});

/** Opens the worktrees of the repository that the host was started in. */
export const openings = (root: string): Openings => {
  /** The shared Git folder, once a review was read. */
  let repository: string | undefined;
  /** The worktrees that were read. */
  const opened = new Set<string>();
  /** The worktree that was read last, which a page that reloads goes back to. */
  let last: string | undefined;

  /**
   * Reads a worktree, or answers nothing when it is gone. The page can only ask for one that Git
   * lists, so it never names another place to run Git. That can start programs, so check first.
   */
  const readWorktree = Effect.fn('readWorktree')(function* (folder: string, ask: AskBase) {
    if (repository === undefined) {
      return undefined;
    }

    // One that was read before needs no list, so it loads again also when Git cannot make one.
    if (!opened.has(folder) && !(yield* listFolders({ repository, opened })).includes(folder)) {
      return undefined;
    }

    if (!(yield* isStillIn(folder, repository))) {
      return undefined;
    }

    const read = yield* readHeld(folder, ask);

    return read.review.root === folder && read.review.repository === repository ? read : undefined;
  });

  return {
    openLast: Effect.fn('openLast')(function* (ask: AskBase) {
      // The reader sees a problem once. Reloading after that must not lead to it again.
      const forgetLast = Effect.sync(() => {
        last = undefined;
      });

      const reading = last === undefined ? Effect.undefined : readWorktree(last, ask);
      const read = yield* Effect.tapError(reading, () => forgetLast);

      if (read) {
        return read;
      }

      const first = yield* readHeld(root, ask);

      return repository === undefined || first.review.repository === repository
        ? first
        : yield* goneFrom(root);
    }),
    openFolder: Effect.fn('openFolder')(function* (folder: string, ask: AskBase) {
      return (yield* readWorktree(folder, ask)) ?? (yield* goneFrom(folder));
    }),
    wentTo: (review: Pick<OpenReview, 'root' | 'repository'>) => {
      opened.add(review.root);
      repository ??= review.repository;
      last = review.root;
    },
    list: Effect.gen(function* () {
      if (repository === undefined) {
        return yield* new ReviewError({ message: 'Reload the review.' });
      }

      return { repository, found: yield* listBranches({ repository, opened }) };
    }),
  };
};
