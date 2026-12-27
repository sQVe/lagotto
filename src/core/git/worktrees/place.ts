import { resolve } from 'node:path';

import { Effect, FileSystem } from 'effect';

import { ReviewError } from '../../review.ts';
import { execute, git } from '../run.ts';

const readFolder = Effect.fnUntraced(function* (root: string, which: string) {
  const files = yield* FileSystem.FileSystem;
  const folder = (yield* git(root, ['rev-parse', which])).slice(0, -1);

  return yield* files.realPath(resolve(root, folder));
});

/** The shared Git folder. Unlike most of what Git does, asking for it starts no other program. */
export const readRepository = (root: string): ReturnType<typeof readFolder> =>
  readFolder(root, '--git-common-dir');

/** The full name of the branch, or nothing without one. */
export const readBranch = Effect.fn('readBranch')(function* (root: string) {
  const head = yield* execute(root, ['symbolic-ref', '--quiet', 'HEAD']);

  // Git answers 1 without a branch.
  if (head.code > 1) {
    return yield* new ReviewError({ message: 'Git could not read the branch.' });
  }

  // A name need not be UTF-8, and decoding could make two of them the same.
  return head.valid ? head.output.slice(0, -1) : head.bytes.toString('hex');
});

/**
 * What marks and comments belong to, and the repository. Without a branch, they belong to the
 * worktree.
 */
export const readPlace = Effect.fn('readPlace')(function* (root: string) {
  const [branch, shared] = yield* Effect.all([readBranch(root), readRepository(root)], {
    concurrency: 'unbounded',
  });

  const repository = branch === '' ? yield* readFolder(root, '--absolute-git-dir') : shared;

  return { place: { repository, branch }, repository: shared };
});
