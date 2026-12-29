import { Clock, Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readRemotes } from '../../core/git/remotes.ts';

/** Remotes change much less often than threads do. */
const keptFor = 60_000;
/** A disk that hangs must not hold up the states of other projects. */
const longestRead = '2 seconds';

/** Reads the remotes of a repository, by the names that they have on every computer. */
export const remoteReader = (
  isAdded: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>,
): ((
  repository: string,
) => Effect.Effect<
  readonly string[],
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>) => {
  const read = new Map<string, { readonly at: number; readonly remotes: readonly string[] }>();

  return Effect.fnUntraced(function* (repository) {
    const now = yield* Clock.currentTimeMillis;
    const before = read.get(repository);

    if (before && now - before.at < keptFor) {
      return before.remotes;
    }

    // Git can start programs, so it only runs in repositories that the reader opened.
    if (!(yield* isAdded(repository))) {
      return [];
    }

    const remotes = yield* readRemotes(repository).pipe(
      Effect.map((all) => all.map(({ place }) => place)),
      Effect.timeout(longestRead),
      Effect.orElseSucceed(() => []),
    );

    read.set(repository, { at: now, remotes });

    return remotes;
  });
};
