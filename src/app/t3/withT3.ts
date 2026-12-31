import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../core/review.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { AwayBranch, FoundT3, PushedBranch } from '../../core/t3/work.ts';
import { awayBranches } from './awayBranches.ts';
import { foldersOf } from './newProjects.ts';
import { workFinder } from './workFinder.ts';

type Away = ReturnType<typeof awayBranches>;
type Opened = Parameters<typeof awayBranches>[0];

interface Known extends Opened {
  readonly t3: T3 | undefined;
  readonly home: string | undefined;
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
  home,
  rootOf,
}: Known): {
  /** Whether T3 has a folder for a project that the reader can add. The page cannot name another. */
  readonly isOffered: (folder: string) => boolean;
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
  const findWork = workFinder(t3, isAdded, home);
  const offered = new Set<string>();
  let connection = 0;

  const forgetOffered = () => {
    offered.clear();
    connection += 1;
  };

  /** Forgets last, because an answer can come meanwhile. A change that fails can still be saved. */
  const thenForget = <A, E>(change: Effect.Effect<A, E>) =>
    Effect.ensuring(change, Effect.sync(forgetOffered));

  const { take, checkOut, findNewer } = awayBranches({ opening, isAdded });

  return {
    take,
    checkOut,
    isOffered: (folder) => offered.has(folder),
    findT3: ({ repositories }) =>
      Effect.suspend(() => {
        const asked = connection;

        return Effect.tap(findWork(repositories), ({ state, newProjects = [] }) =>
          Effect.sync(() => {
            // An answer from another connection says nothing any more.
            if (asked !== connection) {
              return;
            }

            // Another Lagotto can disconnect, and T3 can end the sign-in.
            if (state !== 'on' && state !== 'stopped') {
              forgetOffered();
            }

            // Another window can know more projects, and still list what this one does not.
            for (const folder of foldersOf(newProjects)) {
              offered.add(folder);
            }
          }),
        );
      }),
    findPushed: (pushed, { client }) => {
      const root = rootOf(client.id);

      return root === undefined ? withoutReview : findNewer(root, pushed);
    },
    connectT3: ({ code }) => (t3 ? thenForget(t3.connect(code)) : withoutT3),
    disconnectT3: () => (t3 ? thenForget(t3.disconnect) : withoutT3),
  };
};
