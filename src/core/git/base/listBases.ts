import { Effect } from 'effect';

import { diffOptions } from '../capture.ts';
import type { Checkout } from '../capture.ts';
import { git } from '../run.ts';
import { findBase, firstLine, mergeBase, nameOf } from './base.ts';
import type { AskedBase } from './base.ts';
import { findParent } from './parent.ts';

interface ListedParent {
  readonly name: string;
  readonly commit: string;
  readonly isGuess?: boolean;
}

/** How many files the diff with a commit would have. */
const countFiles = Effect.fn('countFiles')(function* (
  { root, indexFile }: Checkout,
  commit: string,
) {
  const list = (args: string[]) => git(root, args, undefined, indexFile);

  const [changed, others] = yield* Effect.all(
    [
      list([...diffOptions, '--find-renames', '--name-only', '-z', commit, '--']),
      list(['ls-files', '--others', '--exclude-standard', '-z']),
    ],
    { concurrency: 'unbounded' },
  );

  return (changed + others).split('\0').length - 1;
});

/** The branch that this one may be built on, with the commit that picking it takes. */
const readParent = Effect.fn('readParent')(function* (root: string, ref: string, own: string) {
  const parent = yield* findParent(root, ref, own);
  const base = parent && (yield* findBase(root, ref, { name: parent.name }));

  return base?.chosen && { ...base.chosen, isGuess: parent?.isGuess === true };
});

/** The branches to compare with. */
export const listBases = Effect.fn('listBases')(function* (
  checkout: Checkout,
  { ref, name }: { readonly ref: string; readonly name: string },
  { asked, own: before }: { readonly asked: AskedBase | undefined; readonly own: string },
) {
  const { root } = checkout;
  const format = '--format=%(refname)%00%(symref)';
  const sorted = ['--sort=-committerdate', format, 'refs/heads', 'refs/remotes'];

  // Another branch can be checked out since the review was read. That has a base of its own.
  const head = yield* git(root, ['rev-parse', '--symbolic-full-name', 'HEAD']);
  const isDetached = firstLine(head) === 'HEAD';
  const own = isDetached ? '' : nameOf(firstLine(head));
  const last = own === before && asked ? { ...asked, isOff: false } : undefined;

  const [listed, usual, found] = yield* Effect.all(
    [git(root, ['for-each-ref', ...sorted]), mergeBase(root, ref), findBase(root, ref, last)],
    { concurrency: 'unbounded' },
  );

  const parent: ListedParent | undefined = found?.chosen ?? (yield* readParent(root, ref, own));
  const shown = new Set([nameOf(ref), own, parent?.name]);

  const names = listed.split('\n').flatMap((line) => {
    const [branch = '', target] = line.split('\0');
    const isListed = branch !== '' && target === '';

    // Another name that is not valid text would read as the same one.
    return isListed && !branch.includes('\uFFFD') ? [nameOf(branch)] : [];
  });

  const count = (commit: string) => countFiles(checkout, commit);
  const isGuess = parent?.isGuess === true;
  const first = parent && { parent: { name: parent.name, files: yield* count(parent.commit) } };

  return {
    ...first,
    ...(isGuess ? { isGuess } : {}),
    default: { name, files: usual === undefined ? 0 : yield* count(usual) },
    others: Array.from(new Set(names)).filter((other) => !shown.has(other)),
  };
});
