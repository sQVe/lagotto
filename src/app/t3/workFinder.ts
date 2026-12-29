import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { T3 } from '../../core/t3/t3.ts';
import type { Work } from '../../core/t3/work.ts';
import type { remoteReader } from './remotes.ts';

/** Finds what the threads of T3 do in the repositories that the reader has in Lagotto. */
export const workFinder = (
  remotesOf: ReturnType<typeof remoteReader>,
): ((
  threads: Effect.Success<T3['find']>['threads'],
  repositories: readonly string[],
) => Effect.Effect<
  readonly Work[],
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>) =>
  Effect.fn('findWork')(function* (threads, repositories) {
    const isAway = threads.some(({ place }) => place.elsewhere !== undefined);

    // Without a thread elsewhere, no remote says anything.
    const asked = isAway ? repositories : [];

    const known = yield* Effect.forEach(
      asked,
      (repository) => Effect.map(remotesOf(repository), (remotes) => ({ repository, remotes })),
      { concurrency: 'unbounded' },
    );

    return threads.flatMap(({ state, title, place: { folder, elsewhere } }): readonly Work[] => {
      if (folder !== undefined) {
        return [{ state, title, folder }];
      }

      if (elsewhere === undefined) {
        return [];
      }

      const { computer, branch, remote } = elsewhere;

      return known
        .filter(({ remotes }) => remotes.includes(remote))
        .map(({ repository }) => ({
          state,
          title,
          elsewhere: { computer, branch, repository, remote },
        }));
    });
  });
