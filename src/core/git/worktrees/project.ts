import { basename } from 'node:path';

import { Effect, FileSystem, Option } from 'effect';

import { ReviewError } from '../../review.ts';
import { execute, findTop } from '../run.ts';
import { readRepository } from './place.ts';
import { listBranches } from './worktrees.ts';

const readTop = Effect.fnUntraced(function* (folder: string) {
  const files = yield* FileSystem.FileSystem;

  return yield* files.realPath(yield* findTop(folder));
});

/**
 * Finds the worktree to open for a folder in a repository. A repository can keep its worktrees beside
 * a bare Git folder. For a folder without one, take the one that was opened last, or changed last.
 */
export const findProject = Effect.fn('findProject')(
  function* (folder: string, openedIn: (repository: string) => readonly string[]) {
    const files = yield* FileSystem.FileSystem;
    const info = yield* Effect.option(files.stat(folder));

    if (Option.isNone(info) || info.value.type !== 'Directory') {
      return yield* new ReviewError({ message: 'It is not a folder.' });
    }

    // Asking for the top folder says why Git refuses this one.
    const repository = yield* readRepository(folder).pipe(
      Effect.tapErrorTag('ReviewError', () => findTop(folder)),
    );

    const top = yield* Effect.option(readTop(folder));

    if (Option.isSome(top)) {
      const { code } = yield* execute(top.value, ['rev-parse', '--verify', '--quiet', 'HEAD']);

      if (code !== 0) {
        return yield* new ReviewError({ message: 'It has no commits yet.' });
      }

      return { folder: top.value, repository };
    }

    const visited = openedIn(repository);
    const branches = yield* listBranches({ repository, opened: new Set(visited) });
    const there = new Set(branches.map((branch) => branch.folder));
    const [latest] = branches.toSorted((one, other) => other.changed - one.changed);
    const found = visited.find((other) => there.has(other)) ?? latest?.folder;

    if (found === undefined) {
      return yield* new ReviewError({ message: 'No branch is checked out there.' });
    }

    return { folder: found, repository };
  },
  (finding, folder) =>
    finding.pipe(
      Effect.mapError(
        ({ message }) =>
          new ReviewError({ message: 'Could not open ' + basename(folder) + '. ' + message }),
      ),
    ),
);
