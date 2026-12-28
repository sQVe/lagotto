import { Effect, Fiber } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import { fetchPushed, findPushed, findRemote, trackPushed } from '../remotes.ts';
import { execute, git } from '../run.ts';
import { readBranch } from './place.ts';

/** A branch in a worktree here, that another computer pushes to as well. */
interface Pushed {
  readonly folder: string;
  readonly repository: string;
  /** The name that the remote has on every computer. */
  readonly remote: string;
  readonly branch: string;
}

type FromGit<A> = Effect.Effect<
  A,
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>;

const refuse = (why: string) =>
  new ReviewError({ message: why + ' Your branch and files stay as they are.' });

/** Whether a commit is in the history of another. Git may not have either of them. */
const isIn = (folder: string, commit: string, other: string) =>
  execute(folder, ['merge-base', '--is-ancestor', commit, other]).pipe(
    Effect.map(({ code }) => code === 0),
  );

/** Finds the pushed commit that the worktree lacks, or nothing without one. It writes nothing. */
export const findNewer: (pushed: Pushed) => FromGit<string | undefined> = Effect.fn('findNewer')(
  function* ({ folder, repository, remote: place, branch }) {
    const remote = yield* findRemote(repository, place);

    if (remote === undefined) {
      return undefined;
    }

    const commit = yield* findPushed(repository, remote, branch);

    return commit === undefined || (yield* isIn(folder, commit, 'HEAD')) ? undefined : commit;
  },
);

/** A hook can also install what the project needs. */
const longestMove = '10 minutes';

/** Moves the branch forward to what was pushed. It never touches work that is only here. */
export const takePushed: (pushed: Pushed) => FromGit<void> = Effect.fn('takePushed')(
  function* (pushed) {
    const { folder, repository, remote: place, branch } = pushed;
    const remote = yield* findRemote(repository, place);
    const commit = yield* findNewer(pushed);

    if (remote === undefined || commit === undefined) {
      return undefined;
    }

    if (!(yield* fetchPushed(repository, { remote, branch, commit }))) {
      return yield* refuse('Git could not fetch ' + branch + '.');
    }

    // The reader can do much during a fetch, so all of this comes after it, the slowest first.
    const edits = yield* git(folder, ['status', '--porcelain', '--untracked-files=all']);

    if (edits !== '') {
      return yield* refuse(
        'New work on ' +
          branch +
          ' is pushed, but there are changes here that are not committed. Set them aside to load it.',
      );
    }

    if (!(yield* isIn(folder, 'HEAD', commit))) {
      return yield* refuse(
        'New work on ' +
          branch +
          ' is pushed, but there are commits here that it does not have, so Git cannot move the branch forward.',
      );
    }

    // Another branch can be checked out by now, or none during a rebase.
    if ((yield* readBranch(folder)) !== 'refs/heads/' + branch) {
      return undefined;
    }

    const options = [
      '--quiet',
      '--ff-only',
      '--no-autostash',
      // The settings of a branch can ask for another kind of merge.
      '--no-squash',
      // Git otherwise replaces a file that it ignores here, which nobody has a copy of.
      '--no-overwrite-ignore',
    ];

    const move = execute(folder, ['merge', ...options, commit]).pipe(
      Effect.timeoutOption(longestMove),
    );

    // Half a move would be worse than a late one, so it goes on when nobody waits for it anymore.
    yield* Effect.flatMap(Effect.forkDetach(move), Fiber.join);

    // A hook that fails or hangs after the move makes it look as if all of it did.
    if (!(yield* isIn(folder, commit, 'HEAD'))) {
      return yield* new ReviewError({
        message:
          'Git could not move ' +
          branch +
          ' to what is pushed. Check git status. A file here that Git ignores can also be in the way.',
      });
    }

    yield* trackPushed(repository, { remote, branch, commit });

    return undefined;
  },
);
