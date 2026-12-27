import { Effect, Option } from 'effect';
import type { FileSystem, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readReview } from '../core/git/git.ts';
import type { AskBase } from '../core/git/git.ts';
import {
  isIn,
  isListed,
  isStillIn,
  listBranches,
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
  /** Lets the page ask for a worktree that the reader picked, also in a new repository. */
  readonly allow: (worktree: { readonly folder: string; readonly repository: string }) => void;
  /** Remembers a review that the page got. */
  readonly wentTo: (review: Pick<OpenReview, 'root' | 'repository'>) => void;
  /** Lists the branches of a repository, so that the page can ask for them. */
  readonly list: (
    repository: string,
    visited: readonly string[],
  ) => Effect.Effect<Effect.Success<ReturnType<typeof listBranches>>, ReviewError, Services>;
  readonly hasOpened: (repository: string) => boolean;
  /** The repository that the host was started in, once a review of it was read. */
  readonly first: () => string | undefined;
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

/** Opens the worktrees of the repository that the host was started in, and of the known ones. */
export const openings = (root: string): Openings => {
  /** The shared Git folder of the first worktree, once that was read. */
  let first: string | undefined;
  /** The worktrees that were read, with the repository of each. */
  const opened = new Map<string, string>();
  /** The worktrees that Git listed or the reader picked, with the repository of each. */
  const listed = new Map<string, string>();
  /** The worktree that was read last, which a page that reloads goes back to. */
  let last: string | undefined;

  const knownOf = (repository: string, visited: readonly string[]) => {
    const own = Array.from(opened).filter(([, other]) => other === repository);

    return { repository, opened: new Set([...own.map(([folder]) => folder), ...visited]) };
  };

  /**
   * Reads a worktree, or answers nothing when it is gone. The page can only ask for one that Git
   * lists, so it never names another place to run Git. That can start programs, so check first.
   */
  const readWorktree = Effect.fn('readWorktree')(function* (folder: string, ask: AskBase) {
    const repository = listed.get(folder) ?? opened.get(folder) ?? first;

    if (repository === undefined) {
      return undefined;
    }

    // One that was read before needs no list, so it loads again also when Git cannot make one.
    const isKnown = opened.get(folder) === repository;

    const candidates = listed.has(folder) ? [folder] : [];

    if (!isKnown && !(yield* isListed(knownOf(repository, candidates), folder))) {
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
      const again = yield* Effect.tapError(reading, () => forgetLast);

      if (again) {
        return again;
      }

      if (first !== undefined && !(yield* isIn(root, first))) {
        return yield* goneFrom(root);
      }

      const read = yield* readHeld(root, ask);

      return first === undefined || read.review.repository === first ? read : yield* goneFrom(root);
    }),
    openFolder: Effect.fn('openFolder')(function* (folder: string, ask: AskBase) {
      return (yield* readWorktree(folder, ask)) ?? (yield* goneFrom(folder));
    }),
    allow: ({ folder, repository }) => {
      listed.set(folder, repository);
    },
    wentTo: (review) => {
      opened.set(review.root, review.repository);
      first ??= review.repository;
      last = review.root;
    },
    list: Effect.fn('list')(function* (repository: string, visited) {
      const found = yield* listBranches(knownOf(repository, visited));

      found.forEach(({ folder }) => listed.set(folder, repository));

      return found;
    }),
    hasOpened: (repository) => Array.from(opened.values()).includes(repository),
    first: () => first,
  };
};
