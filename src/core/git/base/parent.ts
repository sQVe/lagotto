import { Effect } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { BaseNote, ReviewError } from '../../review.ts';
import { execute, git } from '../run.ts';
import { findLive, firstLine, nameOf, readPresent } from './base.ts';
import type { AskedBase } from './base.ts';

/** The name of a branch on any remote, such as the fork that this one is pushed to. */
const nameThere = (ref: string) =>
  /^refs\/remotes\/[^/]+\/(?<name>.+)$/u.exec(ref)?.groups?.['name'];

/** The branches and their last commits, without this one and the default one, here or on a remote. */
const readTips = Effect.fn('readTips')(function* (root: string, defaultRef: string, own: string) {
  const format = '--format=%(objectname)%00%(refname)%00%(symref)';
  const folders = ['refs/heads', 'refs/remotes'];
  const args = ['for-each-ref', '--sort=-committerdate', format, ...folders];
  const listed = yield* git(root, args);

  return listed.split('\n').flatMap((line) => {
    const [commit = '', ref = '', target] = line.split('\0');
    const isBranch = ref !== '' && target === '' && !ref.includes('\uFFFD');

    const name = nameOf(ref);
    const isOwn = name === own || nameThere(ref) === own;
    const isKnown = isOwn || name === nameOf(defaultRef);

    return isBranch && !isKnown ? [{ commit, ref, name }] : [];
  });
});

/** The branch that `gh` or another tool noted, which nobody updates once that is merged. */
const readNoted = Effect.fn('readNoted')(function* (root: string, defaultRef: string, own: string) {
  if (own === '') {
    return undefined;
  }

  const key = 'branch.' + own + '.gh-merge-base';
  const noted = yield* execute(root, ['config', '--get', key]);
  const name = firstLine(noted.output);

  if (noted.code !== 0 || ['', own, nameOf(defaultRef)].includes(name)) {
    return undefined;
  }

  const commit = yield* findLive(root, defaultRef, yield* readPresent(root, name));

  return commit === undefined ? undefined : name;
});

/** Git can walk the whole history for each of these. */
const mostSearched = 100;
const mostCompared = 20;

type Tips = Effect.Success<ReturnType<typeof readTips>>;

/** The commits of this branch that the default one lacks, the newest first, and where they start. */
const readOwn = Effect.fn('readOwn')(function* (root: string, defaultRef: string) {
  const range = ['rev-list', '--topo-order', '--parents', 'HEAD', '^' + defaultRef];
  const listed = yield* git(root, range);
  const lines = listed.split('\n').filter(Boolean);
  const commits = lines.map((line) => line.split(' '));
  const own = new Set(commits.map(([commit = '']) => commit));
  const first = commits.filter(([, ...before]) => !before.some((commit) => own.has(commit)));

  return { own, starts: first.map(([commit = '']) => commit) };
});

/** The newest branches that have one of the commits. */
const readSharing = Effect.fn('readSharing')(function* (
  root: string,
  tips: Tips,
  commits: readonly string[],
) {
  const newest = tips.slice(0, mostSearched);

  if (newest.length === 0) {
    return [];
  }

  // This branch started with the oldest, and most others came with what it merged in.
  const having = commits.slice(-mostSearched).flatMap((commit) => ['--contains', commit]);
  const refs = newest.map(({ ref }) => ref);
  const listed = yield* git(root, ['for-each-ref', '--format=%(refname)', ...having, ...refs]);
  const sharing = new Set(listed.split('\n'));

  return newest.filter(({ ref }) => sharing.has(ref));
});

/** Counts the commits of this branch that neither the default one nor any of the others has. */
const countMissing = (root: string, defaultRef: string, refs: readonly string[]) => {
  const without = [defaultRef, ...refs].map((ref) => '^' + ref);

  return git(root, ['rev-list', '--count', 'HEAD', ...without]).pipe(Effect.map(Number));
};

/** Counts for each branch, and tells which can be the parent, because they did not take this one in. */
const compare = Effect.fn('compare')(function* (
  root: string,
  defaultRef: string,
  { head, tips }: { readonly head: string; readonly tips: Tips },
) {
  const compared = yield* Effect.forEach(
    tips,
    (tip) =>
      Effect.map(countMissing(root, defaultRef, [tip.ref]), (missing) => ({ ...tip, missing })),
    { concurrency: 8 },
  );

  const later = compared.filter(({ commit, missing }) => missing === 0 && commit !== head);
  // Its copy here or on a remote can be older, but the name stands for both.
  const names = new Set(later.map(({ name }) => name));

  const possible = compared.filter(({ name }) => !names.has(name));

  return { possible, sharing: compared.filter((tip) => !later.includes(tip)) };
});

/**
 * Finds the branch that shares the most commits with this one. It is a guess when it has others too,
 * because it can be the parent after it moved on, but also a sibling. It is also one when another
 * branch shares commits that it lacks, because one of the two was merged into this branch.
 */
export const findParent = Effect.fn('findParent')(function* (
  root: string,
  defaultRef: string,
  ownName: string,
): Effect.fn.Return<
  { readonly name: string; readonly isGuess: boolean } | undefined,
  ReviewError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const [noted, tips, { own, starts }] = yield* Effect.all(
    [
      readNoted(root, defaultRef, ownName),
      readTips(root, defaultRef, ownName),
      readOwn(root, defaultRef),
    ],
    { concurrency: 'unbounded' },
  );

  const [head = ''] = own;

  if (noted !== undefined) {
    const named = tips.filter(({ name }) => name === noted);
    const { possible } = yield* compare(root, defaultRef, { head, tips: named });

    if (possible.length > 0) {
      return { name: noted, isGuess: false };
    }
  }

  if (own.size === 0) {
    return undefined;
  }

  const inside = tips.filter(({ commit }) => own.has(commit));
  const outside = tips.filter(({ commit }) => !own.has(commit));
  const reached = yield* readSharing(root, outside, starts);
  const nearest = [...inside, ...reached].slice(0, mostCompared);
  const { possible, sharing } = yield* compare(root, defaultRef, { head, tips: nearest });
  const [closest] = possible.toSorted((one, other) => one.missing - other.missing);

  if (!closest) {
    return undefined;
  }

  // At HEAD it can be a copy of this branch, or its parent while this one has no commits.
  if (closest.commit === head || !own.has(closest.commit)) {
    return { name: closest.name, isGuess: true };
  }

  const refs = sharing.map(({ ref }) => ref);
  const missing = yield* countMissing(root, defaultRef, refs);

  return { name: closest.name, isGuess: missing < closest.missing };
});

/** Says which branch this one is built on. The review opens without it too. */
export const readSuggestion = (
  root: string,
  defaultRef: string,
  { own, remembered }: { readonly own: string; readonly remembered: AskedBase | undefined },
): Effect.Effect<
  typeof BaseNote.Type | undefined,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> =>
  // The reader who went back to the default branch knows about the other one.
  remembered
    ? Effect.undefined
    : findParent(root, defaultRef, own).pipe(
        Effect.map((parent) =>
          parent?.isGuess === false ? { kind: 'suggested' as const, name: parent.name } : undefined,
        ),
        Effect.orElseSucceed(() => undefined),
      );
