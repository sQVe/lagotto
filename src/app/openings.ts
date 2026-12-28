import { Effect, Option } from 'effect';
import type { FileSystem, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readReview } from '../core/git/git.ts';
import type { AskBase, FindDefault } from '../core/git/git.ts';
import {
  isIn,
  isListed,
  isStillIn,
  listBranches,
  readState,
} from '../core/git/worktrees/worktrees.ts';
import type { savedReviews } from '../core/openedReviews.ts';
import { NothingOpen, ReviewError } from '../core/review.ts';

type OpenReview = Effect.Success<ReturnType<typeof readReview>>;

type Services = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;

/** Reads a review, and what its worktree held just before. */
export type Reading<E = ReviewError> = Effect.Effect<
  { readonly review: OpenReview; readonly held: string },
  E,
  Services | Scope.Scope
>;

export interface Openings {
  /**
   * Goes back to the last worktree. When that is gone, it is the folder that the reader started
   * Lagotto for, or nothing. Another branch could look like the one they left.
   */
  readonly openLast: (ask: AskBase) => Reading<ReviewError | NothingOpen>;
  readonly openFolder: (folder: string, ask: AskBase) => Reading;
  /** Lets the page ask for a worktree that the reader picked, also in a new repository. */
  readonly allow: (worktree: { readonly folder: string; readonly repository: string }) => void;
  /** The repository of a worktree that was read and is still there. */
  readonly repositoryIn: (folder: string) => Effect.Effect<string | undefined, never, Services>;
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
const readHeld = Effect.fn('readHeld')(function* (
  folder: string,
  ask: AskBase,
  findDefault: FindDefault,
) {
  const before = yield* Effect.option(readState(folder));
  const review = yield* readReview(folder, ask, findDefault);
  const held = review.root === folder ? before : yield* Effect.option(readState(review.root));

  return { review, held: Option.getOrElse(held, () => '') };
});

/** Opens the worktrees of the repository that the host was started in, and of the known ones. */
export const openings = (
  /** Nothing when the reader named no folder. */
  root: string | undefined,
  visits: Pick<ReturnType<typeof savedReviews>, 'read'>,
  choices: {
    /** The repositories that the reader removed. */
    readonly removed: Effect.Effect<readonly string[], never, FileSystem.FileSystem>;
    readonly findDefault: FindDefault;
  },
): Openings => {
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
   * Whether a worktree is there to read. The page can only ask for one that Git lists, so it never
   * names another place to run Git. That can start programs, so check first.
   */
  const isThere = Effect.fn('isThere')(function* (folder: string, repository: string) {
    // One that was read before needs no list, so it loads again also when Git cannot make one.
    if (opened.get(folder) === repository) {
      return yield* isStillIn(folder, repository);
    }

    if (!listed.has(folder)) {
      const isNamed = yield* isListed(knownOf(repository, []), folder);

      return isNamed && (yield* isStillIn(folder, repository));
    }

    // The whole repository can be gone, and then Git cannot list anything either.
    return (
      (yield* isStillIn(folder, repository)) &&
      (yield* isListed(knownOf(repository, [folder]), folder))
    );
  });

  /** Reads a worktree, or answers nothing when it is gone. */
  const readWorktree = Effect.fn('readWorktree')(function* (folder: string, ask: AskBase) {
    const repository = listed.get(folder) ?? opened.get(folder) ?? first;

    if (repository === undefined || !(yield* isThere(folder, repository))) {
      return undefined;
    }

    const read = yield* readHeld(folder, ask, choices.findDefault);

    return read.review.root === folder && read.review.repository === repository ? read : undefined;
  });

  const openRoot = Effect.fn('openRoot')(function* (folder: string, ask: AskBase) {
    if (first !== undefined && !(yield* isIn(folder, first))) {
      return yield* goneFrom(folder);
    }

    const read = yield* readHeld(folder, ask, choices.findDefault);

    return first === undefined || read.review.repository === first ? read : yield* goneFrom(folder);
  });

  const openSaved = Effect.fn('openSaved')(function* (ask: AskBase) {
    const {
      latest: [saved],
      problem,
    } = yield* visits.read;

    if (problem !== undefined) {
      return yield* new ReviewError({ message: problem });
    }

    if (saved === undefined) {
      return yield* new NothingOpen();
    }

    listed.set(saved.folder, saved.repository);

    const read = yield* readWorktree(saved.folder, ask);

    return read?.review.place.branch === saved.branch ? read : yield* new NothingOpen();
  });

  return {
    openLast: Effect.fn('openLast')(function* (ask: AskBase) {
      // The reader sees a problem once. Reloading after that must not lead to it again.
      const forgetLast = Effect.sync(() => {
        last = undefined;
      });

      // Another host can remove a repository too, so ask the file.
      const removed = yield* choices.removed;
      const isLeft = (repository = '') => removed.includes(repository);
      const back = last !== undefined && isLeft(opened.get(last)) ? undefined : last;
      const reading = back === undefined ? Effect.undefined : readWorktree(back, ask);
      const again = yield* Effect.tapError(reading, () => forgetLast);

      if (again) {
        return again;
      }

      return yield* root === undefined || isLeft(first) ? openSaved(ask) : openRoot(root, ask);
    }),
    openFolder: Effect.fn('openFolder')(function* (folder: string, ask: AskBase) {
      return (yield* readWorktree(folder, ask)) ?? (yield* goneFrom(folder));
    }),
    allow: ({ folder, repository }) => {
      listed.set(folder, repository);
    },
    repositoryIn: Effect.fn('repositoryIn')(function* (folder: string) {
      const repository = opened.get(folder);

      if (repository === undefined) {
        return undefined;
      }

      const isThereStill = yield* Effect.orElseSucceed(isStillIn(folder, repository), () => false);

      return isThereStill ? repository : undefined;
    }),
    wentTo: (review) => {
      opened.set(review.root, review.repository);
      first ??= review.repository;
      last = review.root;
    },
    list: Effect.fn('list')(function* (repository: string, visited) {
      const found = yield* listBranches(
        knownOf(repository, visited),
        yield* choices.findDefault(repository),
      );

      found.forEach(({ folder }) => listed.set(folder, repository));

      return found;
    }),
    hasOpened: (repository) => Array.from(opened.values()).includes(repository),
    first: () => first,
  };
};
