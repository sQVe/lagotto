import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../core/review.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { FoundT3 } from '../../core/t3/work.ts';
import { workFinder } from './workFinder.ts';

interface Known {
  readonly t3: T3 | undefined;
  /** Whether the reader opened a repository. */
  readonly isAdded: (repository: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>;
}

type FromGit<A> = Effect.Effect<
  A,
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>;

const withoutT3 = Effect.fail(new ReviewError({ message: 'Lagotto cannot reach T3 here.' }));

/** Answers what a page asks about T3. */
export const withT3 = ({
  t3,
  isAdded,
}: Known): {
  readonly findT3: (asked: {
    readonly repositories: readonly string[];
  }) => FromGit<typeof FoundT3.Type>;
  readonly connectT3: (asked: { readonly code: string }) => ReturnType<T3['connect']>;
  readonly disconnectT3: () => T3['disconnect'] | typeof withoutT3;
} => {
  const findWork = workFinder(t3, isAdded);

  return {
    findT3: ({ repositories }) => findWork(repositories),
    connectT3: ({ code }) => t3?.connect(code) ?? withoutT3,
    disconnectT3: () => t3?.disconnect ?? withoutT3,
  };
};
