import { Effect, FileSystem } from 'effect';
import type { Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readReview } from '../core/git/git.ts';
import type { AskBase } from '../core/git/git.ts';
import { listBranches, listFolders } from '../core/git/worktrees/worktrees.ts';
import { ReviewError } from '../core/review.ts';

type OpenReview = Effect.Success<ReturnType<typeof readReview>>;

type Services = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;

interface Openings {
  readonly openFirst: (
    ask: AskBase,
  ) => Effect.Effect<OpenReview, ReviewError, Services | Scope.Scope>;
  readonly openFolder: (
    folder: string,
    ask: AskBase,
  ) => Effect.Effect<OpenReview, ReviewError, Services | Scope.Scope>;
  /** Remembers a review that the page got. */
  readonly wentTo: (review: Pick<OpenReview, 'root' | 'repository'>) => void;
  readonly list: Effect.Effect<
    Effect.Success<ReturnType<typeof listBranches>>,
    ReviewError,
    Services
  >;
}

const goneFrom = (folder: string) =>
  new ReviewError({ message: 'There is no worktree in ' + folder + ' any more.' });

/** Opens the worktrees of the repository that the host was started in. */
export const openings = (root: string): Openings => {
  /** The shared Git folder, once a review was read. */
  let repository: string | undefined;
  /** The worktrees that were read. */
  const opened = new Set<string>();

  return {
    openFirst: (ask) => readReview(root, ask),
    /** The page can only ask for one that Git lists, so it never names another place to run Git. */
    openFolder: Effect.fn('openFolder')(function* (folder: string, ask: AskBase) {
      if (repository === undefined) {
        return yield* goneFrom(folder);
      }

      // One that was read before needs no list, so it loads again also when Git cannot make one.
      if (!opened.has(folder) && !(yield* listFolders({ repository, opened })).includes(folder)) {
        return yield* goneFrom(folder);
      }

      const files = yield* FileSystem.FileSystem;

      if (!(yield* Effect.orElseSucceed(files.exists(folder), () => false))) {
        return yield* goneFrom(folder);
      }

      const review = yield* readReview(folder, ask);

      // In a folder that lost its link to the repository, Git finds the one around it instead.
      return review.root === folder && review.repository === repository
        ? review
        : yield* goneFrom(folder);
    }),
    wentTo: (review) => {
      opened.add(review.root);
      repository ??= review.repository;
    },
    list: Effect.suspend(() =>
      repository === undefined
        ? Effect.fail(new ReviewError({ message: 'Reload the review.' }))
        : listBranches({ repository, opened }),
    ),
  };
};
