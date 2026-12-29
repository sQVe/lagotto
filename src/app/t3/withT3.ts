import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../core/review.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { AwayBranch, FoundT3, PushedBranch } from '../../core/t3/work.ts';
import { awayBranches } from './awayBranches.ts';
import { openedHere } from './openedHere.ts';
import { remoteReader } from './remotes.ts';
import { workFinder } from './workFinder.ts';

type Away = ReturnType<typeof awayBranches>;
type Opened = Parameters<typeof awayBranches>[0];

interface Known extends Opened {
  readonly t3: T3 | undefined;
  /** The worktree that a page shows, or nothing without one. */
  readonly rootOf: (client: number) => string | undefined;
}

interface Asking {
  readonly client: { readonly id: number };
}

type FromGit<A, E = never> = Effect.Effect<
  A,
  E,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>;

const withoutT3 = Effect.fail(new ReviewError({ message: 'Lagotto cannot reach T3 here.' }));

/** Answers what a page asks about T3, and about what is pushed from the computers in it. */
export const withT3 = ({
  t3,
  opening,
  isAdded,
  rootOf,
}: Known): {
  readonly take: Away['take'];
  readonly findT3: (asked: {
    readonly repositories: readonly string[];
  }) => FromGit<typeof FoundT3.Type>;
  readonly findPushed: (
    pushed: PushedBranch,
    asking: Asking,
  ) => FromGit<string | null, ReviewError>;
  readonly checkOut: (away: AwayBranch) => FromGit<string, ReviewError>;
  readonly connectT3: (asked: { readonly code: string }) => ReturnType<T3['connect']>;
  readonly disconnectT3: () => T3['disconnect'] | typeof withoutT3;
  readonly followT3: (asked: {
    readonly isOn: boolean;
    readonly code?: string;
  }) => ReturnType<T3['follow']> | typeof withoutT3;
} => {
  const remotesOf = remoteReader(isAdded);
  const findWork = workFinder(t3, remotesOf);
  const findOpened = openedHere({ t3, opening, isAdded, remotesOf });
  const { take, checkOut, findNewer } = awayBranches({ opening, isAdded });

  return {
    take,
    checkOut,
    findT3: ({ repositories }) =>
      Effect.zipWith(
        findWork(repositories),
        findOpened(repositories),
        (found, open) => ({ ...found, ...open }),
        { concurrent: true },
      ),
    findPushed: (pushed, { client }) => {
      const root = rootOf(client.id);

      return root === undefined ? Effect.succeed(null) : findNewer(root, pushed);
    },
    connectT3: ({ code }) => t3?.connect(code) ?? withoutT3,
    disconnectT3: () => t3?.disconnect ?? withoutT3,
    followT3: ({ isOn, code }) => t3?.follow(isOn, code) ?? withoutT3,
  };
};
