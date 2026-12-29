import { Clock, Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { findListed, findWorktree } from '../../core/git/worktrees/worktrees.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { FoundT3, OpenedThread } from '../../core/t3/work.ts';
import type { Openings } from '../openings.ts';

type FromGit<A> = Effect.Effect<
  A,
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>;

type OpenedPlace = NonNullable<Effect.Success<T3['findOpened']>['opened']>;

interface FoundPlace {
  /** Nothing when it is in no project of the reader. */
  readonly repository: string | undefined;
  readonly place: Omit<OpenedThread, 'at'>;
}

interface Known {
  readonly t3: Pick<T3, 'findOpened'> | undefined;
  readonly opening: Pick<Openings, 'allow'>;
  /** Whether the reader has a repository in Lagotto. They can remove it at any time. */
  readonly isAdded: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>;
  readonly remotesOf: (repository: string) => FromGit<readonly string[]>;
}

/** T3 can still be making the worktree, or the reader adds the project or checks out the branch. */
const missingFor = 3000;

/** Finds the thread that is open in T3, as long as it works in a project of the reader. */
export const openedHere = ({
  t3,
  opening,
  isAdded,
  remotesOf,
}: Known): ((repositories: readonly string[]) => FromGit<Pick<typeof FoundT3.Type, 'follow'>>) => {
  let last:
    | (FoundPlace & {
        /** Says which place in T3 it was found for. */
        readonly key: string;
        readonly until: number;
      })
    | undefined;

  const findFolder = Effect.fnUntraced(function* (folder: string) {
    const repository = yield* Effect.orElseSucceed(findListed(folder, isAdded), () => undefined);

    return { repository, place: repository === undefined ? {} : { folder } };
  });

  const findBranch = Effect.fnUntraced(function* (
    { computer, remote, branch }: NonNullable<OpenedPlace['elsewhere']>,
    repositories: readonly string[],
  ) {
    const known = yield* Effect.filter(repositories, (repository) =>
      Effect.map(remotesOf(repository), (remotes) => remotes.includes(remote)),
    );

    let first: string | undefined;

    // The reader can have several clones, and only one of them with the branch.
    for (const repository of known) {
      // The reader can have removed it meanwhile, and Git can start programs.
      if (!(yield* isAdded(repository))) {
        continue;
      }

      first ??= repository;

      const folder = yield* Effect.orElseSucceed(findWorktree(repository, branch), () => undefined);

      if (folder !== undefined) {
        return { repository, place: { folder } };
      }
    }

    return first === undefined
      ? { repository: undefined, place: {} }
      : { repository: first, place: { away: { computer, repository: first, branch, remote } } };
  });

  const findPlace = Effect.fnUntraced(function* (
    { folder, elsewhere, at }: OpenedPlace,
    repositories: readonly string[],
  ) {
    const now = yield* Clock.currentTimeMillis;
    // A worktree can have gone to another branch since the thread was opened before.
    const key = JSON.stringify([folder, elsewhere, at]);

    // The same thread is most often still open.
    if (last?.key === key && now < last.until) {
      return last;
    }

    const nowhere: FoundPlace = { repository: undefined, place: {} };
    const there = elsewhere ? findBranch(elsewhere, repositories) : Effect.succeed(nowhere);
    const found: FoundPlace = yield* folder === undefined ? there : findFolder(folder);
    const isKept = found.repository !== undefined && (yield* isAdded(found.repository));
    const { place, repository } = isKept ? found : nowhere;

    if (place.folder !== undefined && repository !== undefined) {
      opening.allow({ folder: place.folder, repository });
    }

    last = {
      key,
      place,
      repository,
      until: place.folder === undefined ? now + missingFor : Infinity,
    };

    return last;
  });

  return Effect.fn('findOpenedHere')(function* (repositories) {
    if (t3 === undefined) {
      return {};
    }

    const { opened, ...follow } = yield* t3.findOpened;

    if (opened === undefined) {
      return { follow };
    }

    const { place, repository } = yield* findPlace(opened, repositories);
    const isHere = repository !== undefined && (yield* isAdded(repository));

    return { follow: { ...follow, opened: { ...(isHere && place), at: opened.at } } };
  });
};
