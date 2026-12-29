import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { T3 } from '../../core/t3/t3.ts';
import type { FoundT3, Work } from '../../core/t3/work.ts';
import type { remoteReader } from './remotes.ts';

/** Finds what T3 does in the repositories that the reader has in Lagotto. */
export const workFinder = (
  t3: Pick<T3, 'find'> | undefined,
  remotesOf: ReturnType<typeof remoteReader>,
): ((
  repositories: readonly string[],
) => Effect.Effect<
  typeof FoundT3.Type,
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>) =>
  Effect.fn('findWork')(function* (repositories) {
    if (t3 === undefined) {
      return { state: 'missing', work: [] };
    }

    const { threads, ...found } = yield* t3.find;
    const isAway = threads.some(({ place }) => place.elsewhere !== undefined);

    // Without a thread elsewhere, no remote says anything.
    const asked = isAway ? repositories : [];

    const known = yield* Effect.forEach(
      asked,
      (repository) => Effect.map(remotesOf(repository), (remotes) => ({ repository, remotes })),
      { concurrency: 'unbounded' },
    );

    const work = threads.flatMap(({ state, place: { folder, elsewhere } }): readonly Work[] => {
      if (folder !== undefined) {
        return [{ state, folder }];
      }

      if (elsewhere === undefined) {
        return [];
      }

      const { computer, branch, remote } = elsewhere;

      return known
        .filter(({ remotes }) => remotes.includes(remote))
        .map(({ repository }) => ({ state, elsewhere: { computer, branch, repository, remote } }));
    });

    return { ...found, work };
  });
