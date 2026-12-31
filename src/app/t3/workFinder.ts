import { join } from 'node:path';

import { Clock, Effect, FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readRemotes } from '../../core/git/remotes.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { FoundT3, NewProject, Work } from '../../core/t3/work.ts';
import { findNewProjects } from './newProjects.ts';

/** Remotes change much less often than threads do. */
const keptFor = 60_000;
/** A disk that hangs must not hold up the states of other projects. */
const longestRead = '2 seconds';

/**
 * Leaves out threads whose worktree was deleted, which T3 keeps. Git would take a folder that is left
 * for a part of a repository around it.
 */
const withPresentThreads = Effect.fnUntraced(function* (project: NewProject) {
  const files = yield* FileSystem.FileSystem;

  const threads = yield* Effect.filter(
    project.threads,
    ({ folder }) =>
      folder === undefined
        ? Effect.succeed(true)
        : files.exists(join(folder, '.git')).pipe(
            Effect.timeout(longestRead),
            Effect.orElseSucceed(() => false),
          ),
    { concurrency: 'unbounded' },
  );

  return { ...project, threads };
});

/** Finds what T3 does in the repositories that the reader has in Lagotto. */
export const workFinder = (
  t3: Pick<T3, 'find'> | undefined,
  isAdded: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>,
  /** The folder of the reader, to write paths shorter. */
  home?: string,
): ((
  repositories: readonly string[],
) => Effect.Effect<
  typeof FoundT3.Type,
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>) => {
  const read = new Map<string, { readonly at: number; readonly remotes: readonly string[] }>();

  const remotesOf = Effect.fnUntraced(function* (repository: string) {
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

  return Effect.fn('findWork')(function* (repositories) {
    if (t3 === undefined) {
      return { state: 'missing', work: [] };
    }

    const { threads, projects = [], ...found } = yield* t3.find;
    const isAway = threads.some(({ place }) => place.elsewhere !== undefined);

    // Without a thread elsewhere or a project, no remote says anything.
    const asked = isAway || projects.length > 0 ? repositories : [];

    const known = yield* Effect.forEach(
      asked,
      (repository) => Effect.map(remotesOf(repository), (remotes) => ({ repository, remotes })),
      { concurrency: 'unbounded' },
    );

    const work = threads.flatMap(
      ({ state, title, place: { folder, elsewhere } }): readonly Work[] => {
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
      },
    );

    const added = yield* Effect.forEach(
      findNewProjects(projects, threads, known, home),
      withPresentThreads,
      { concurrency: 'unbounded' },
    );

    return { ...found, work, ...(added.length > 0 && { newProjects: added }) };
  });
};
