import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../core/review.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { AwayBranch, FoundT3, PushedBranch } from '../../core/t3/work.ts';
import { awayBranches } from './awayBranches.ts';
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

const withoutReview = Effect.fail(new ReviewError({ message: 'Reload the review.' }));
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
} => {
  const findWork = workFinder(t3, isAdded);
  const { take, checkOut, findNewer } = awayBranches({ opening, isAdded });

  return {
    take,
    checkOut,
    findT3: ({ repositories }) => findWork(repositories),
    findPushed: (pushed, { client }) => {
      const root = rootOf(client.id);

      return root === undefined ? withoutReview : findNewer(root, pushed);
    },
    connectT3: ({ code }) => t3?.connect(code) ?? withoutT3,
    disconnectT3: () => t3?.disconnect ?? withoutT3,
  };
};
