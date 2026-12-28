import { dirname, join } from 'node:path';

import { Effect, Exit, FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import { fetchPushed, findPushed, findRemote, trackPushed } from '../remotes.ts';
import { execute, git } from '../run.ts';
import { readBranch } from './place.ts';
import { findMain, isStillIn, named } from './worktrees.ts';

/** A branch that is pushed, but has no worktree on this computer. */
interface Away {
  /** The shared Git folder. */
  readonly repository: string;
  /** The name that the remote has on every computer. */
  readonly remote: string;
  readonly branch: string;
}

/** A hook can also install what the project needs. */
const longestCheckOut = '10 minutes';

const refuse = (why: string) => new ReviewError({ message: why + ' Nothing was changed.' });

const readLocal = (repository: string, ref: string) =>
  execute(repository, [...named, 'rev-parse', '--verify', '--quiet', ref]).pipe(
    Effect.map(({ code, output }) => (code === 0 ? output.trim() : undefined)),
  );

/** Makes a worktree of a pushed branch beside the main one. It never touches work that is here. */
export const checkOut: (
  away: Away,
) => Effect.Effect<
  string,
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> = Effect.fn('checkOut')(function* ({ repository, remote: place, branch }) {
  const files = yield* FileSystem.FileSystem;
  const remote = yield* findRemote(repository, place);

  if (remote === undefined) {
    return yield* refuse('This project has no remote ' + place + ' here.');
  }

  const pushed = yield* findPushed(repository, remote, branch);

  if (pushed === undefined) {
    return yield* refuse(branch + ' is not pushed yet.');
  }

  const main = yield* findMain(repository);

  if (main === undefined) {
    return yield* refuse('Lagotto cannot find the main folder of this project.');
  }

  const folder = join(dirname(main), branch.replaceAll('/', '-'));
  const local = 'refs/heads/' + branch;

  const findOwn = Effect.gen(function* () {
    if (yield* Effect.orElseSucceed(files.exists(folder), () => true)) {
      return yield* refuse('There is already a folder ' + folder + '.');
    }

    const listed = yield* git(
      repository,
      [...named, 'worktree', 'list', '--porcelain', '-z'],
      'Git could not list the worktrees.',
    );

    // A branch without commits is on a worktree before Git has it.
    if (listed.split('\0').includes('branch ' + local)) {
      return yield* refuse(branch + ' is checked out in another folder.');
    }

    const found = yield* readLocal(repository, local);

    if (found !== undefined && found !== pushed) {
      return yield* refuse(branch + ' is here too, with other commits than the pushed one.');
    }

    return found;
  });

  yield* findOwn;

  if (!(yield* fetchPushed(repository, { remote, branch, commit: pushed }))) {
    return yield* refuse('Git could not fetch ' + branch + '.');
  }

  // A fetch can take long enough for somebody else to make one of them.
  const own = yield* findOwn;

  const isNew = own === undefined;

  const add = Effect.gen(function* () {
    yield* execute(repository, [...named, 'worktree', 'add', '--quiet', '--', folder, branch]).pipe(
      Effect.timeoutOption(longestCheckOut),
    );

    // A hook that fails or hangs after the files are there makes it look as if all of it did.
    const isThere = yield* isStillIn(folder, repository);

    if (!isThere || (yield* readBranch(folder)) !== local) {
      return yield* new ReviewError({
        message: 'Git could not make a worktree in ' + folder + '.',
      });
    }

    return yield* Effect.orElseSucceed(files.realPath(folder), () => folder);
  });

  // It would be in the way after the next push. Git keeps one that got a commit meanwhile.
  const removeBranch = Effect.gen(function* () {
    const format = '--format=%(worktreepath)';
    const used = yield* execute(repository, [...named, 'for-each-ref', format, local]);

    if (used.output.trim() === '') {
      yield* execute(repository, [...named, 'update-ref', '-d', local, pushed]);
    }
  }).pipe(Effect.ignore);

  const create = Effect.gen(function* () {
    // Git refuses when somebody else makes the branch first, so a new one is always ours to remove.
    const made = yield* execute(repository, [...named, 'update-ref', local, pushed, '']);

    if (made.code !== 0) {
      return yield* refuse('Git could not make the branch ' + branch + '.');
    }

    return undefined;
  });

  const got = yield* isNew
    ? Effect.acquireUseRelease(
        create,
        () => add,
        (_, exit) => (Exit.isFailure(exit) ? removeBranch : Effect.void),
      )
    : add;

  // The worktree is there, so a note that fails only leaves its branch listed as not pushed.
  yield* trackPushed(repository, { remote, branch, commit: pushed });

  // Git refuses to track a branch of a bare clone, which has no rule for what to fetch.
  if (isNew) {
    const key = 'branch.' + branch;

    yield* execute(repository, [...named, 'config', key + '.remote', remote]);
    yield* execute(repository, [...named, 'config', key + '.merge', local]);
  }

  return got;
});
