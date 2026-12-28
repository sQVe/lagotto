import { Clock, Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { findListed } from '../../core/git/worktrees/worktrees.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { FoundT3 } from '../../core/t3/work.ts';
import type { Openings } from '../openings.ts';

interface Known {
  readonly t3: Pick<T3, 'findOpened'> | undefined;
  readonly opening: Pick<Openings, 'allow'>;
  /** Whether the reader has a repository in Lagotto. They can remove it at any time. */
  readonly isAdded: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>;
}

/** T3 can still be making the worktree, or the reader adds the project later. */
const missingFor = 3000;

/** Finds the thread that is open in T3, as long as its worktree is in a project of the reader. */
export const openedHere = ({
  t3,
  opening,
  isAdded,
}: Known): Effect.Effect<
  Pick<typeof FoundT3.Type, 'follow'>,
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> => {
  let last:
    | {
        readonly folder: string;
        /** Nothing when it is in no project of the reader. */
        readonly repository: string | undefined;
        readonly until: number;
      }
    | undefined;

  const findRepository = Effect.fnUntraced(function* (folder: string) {
    const now = yield* Clock.currentTimeMillis;

    // The same thread is most often still open.
    if (last?.folder === folder && now < last.until) {
      return last.repository;
    }

    const repository = yield* Effect.orElseSucceed(findListed(folder, isAdded), () => undefined);

    if (repository !== undefined) {
      opening.allow({ folder, repository });
    }

    last = { folder, repository, until: repository === undefined ? now + missingFor : Infinity };

    return repository;
  });

  const isHere = Effect.fnUntraced(function* (folder: string) {
    const repository = yield* findRepository(folder);

    return repository !== undefined && (yield* isAdded(repository));
  });

  return Effect.gen(function* () {
    if (t3 === undefined) {
      return {};
    }

    const follow = yield* t3.findOpened;
    const { opened } = follow;

    if (opened?.folder === undefined || (yield* isHere(opened.folder))) {
      return { follow };
    }

    return { follow: { ...follow, opened: { at: opened.at } } };
  });
};
