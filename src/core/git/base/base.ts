import { Effect } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import type { BaseNote } from '../../review.ts';
import { execute, git } from '../run.ts';

export type FromGit<A> = Effect.Effect<A, ReviewError, ChildProcessSpawner.ChildProcessSpawner>;

/** A branch that the reader chose to compare with. */
export interface AskedBase {
  readonly name: string;
  /** The commit last compared with, which the branch itself can have lost since. */
  readonly commit?: string;
  /** The reader compares with the default branch for now. */
  readonly isOff?: boolean;
  /** An earlier choice, to keep if this one gives nothing to compare with. */
  readonly before?: AskedBase;
}

type PutAside = Required<Pick<AskedBase, 'name' | 'commit'>> & { readonly isOff: true };

interface FoundBase {
  /** The commit to compare with. */
  readonly commit: string;
  /** The branch it is from, when that is not the default one. */
  readonly chosen?: { readonly name: string; readonly commit: string };
  /** The branch that was asked for, when it gives nothing to compare with. */
  readonly left?: { readonly name: string; readonly isMerged: boolean };
  /** What the diff shows more or less than the reader may expect. */
  readonly note?: typeof BaseNote.Type;
}

/** A branch that the reader does not compare with now, but may want again. */
export const putAside = (asked: AskedBase | undefined): PutAside | undefined => {
  const { name, commit, isOff } = asked?.before ?? asked ?? {};

  return name !== undefined && commit !== undefined && isOff === true
    ? { name, commit, isOff }
    : undefined;
};

export const firstLine = (output: string): string => output.trim();

const shorten = (ref: string) => ref.replace(/^refs\/(?:remotes|heads)\//u, '');

/** The name of a branch, without the remote that everyone shares. */
export const nameOf = (ref: string): string =>
  shorten(ref.replace(/^refs\/remotes\/origin\//u, ''));

const refsOf = (name: string) =>
  ['heads/', 'remotes/origin/', 'remotes/'].map((folder) => 'refs/' + folder + name);

/** The full name of a branch that the reader wants as the default one, if it is there. */
const findNamed = Effect.fn('findNamed')(function* (
  root: string,
  options: readonly string[],
  name: string,
) {
  // As for the usual one, a local branch is often behind the one that everyone shares. A name with
  // its remote comes first, so that a branch on it that is called `origin/main` cannot stand in.
  const refs = ['remotes/', 'remotes/origin/', 'heads/'].map((folder) => 'refs/' + folder + name);
  const listed = yield* execute(root, [...options, 'for-each-ref', '--format=%(refname)', ...refs]);
  const present = listed.output.split('\n');

  return refs.find((ref) => present.includes(ref));
});

/** The default branch. The reader can name another one than Git does. */
export const readDefault = Effect.fn('readDefault')(function* (
  root: string,
  options: readonly string[] = [],
  /** The branch that the reader wants. */
  wanted?: string,
) {
  const chosen = wanted === undefined ? undefined : yield* findNamed(root, options, wanted);

  if (wanted !== undefined && chosen !== undefined) {
    return {
      ref: chosen,
      name: shorten(chosen),
      notes: { namedDefault: { name: wanted, isFound: true } },
    };
  }

  // Unlike `symbolic-ref`, this leaves out a branch that is gone.
  const asked = ['for-each-ref', '--format=%(symref)', 'refs/remotes/origin/HEAD'];
  const remote = yield* execute(root, [...options, ...asked]);
  // A full ref, so a tag with the same short name cannot stand in for the branch.
  const ref = firstLine(remote.output) || 'refs/heads/main';

  const notes = wanted === undefined ? {} : { namedDefault: { name: wanted, isFound: false } };

  return { ref, name: shorten(ref), notes };
});

/** Fails with the reason why there is nothing to compare with. */
export const failWithoutBase = Effect.fn('failWithoutBase')(function* (
  root: string,
  { ref, name }: Pick<Effect.Success<ReturnType<typeof readDefault>>, 'ref' | 'name'>,
) {
  const listed = yield* git(root, ['for-each-ref', '--format=%(refname)', ref]);

  if (listed.split('\n').includes(ref)) {
    return yield* new ReviewError({ message: 'No common base found with ' + name + '.' });
  }

  const remotes = yield* git(root, ['remote']);

  if (!remotes.split('\n').includes('origin')) {
    const message =
      'No default branch found. There is no remote named origin and no local branch named main.';

    return yield* new ReviewError({ message });
  }

  const fetched = yield* execute(root, ['config', '--get-all', 'remote.origin.fetch']);
  const known = yield* git(root, ['for-each-ref', '--count=1', 'refs/remotes/origin']);
  const isWhole = fetched.output.includes('refs/heads/*') && known !== '';
  // A clone of one branch does not have the default one, and Git cannot point to it then.
  const fetches = isWhole ? [] : ["git remote set-branches origin '*'", 'git fetch origin'];
  const commands = [...fetches, 'git remote set-head origin --auto'].join(' && ');
  const message = 'No default branch found. To set it, run: ' + commands;

  return yield* new ReviewError({ message });
});

/** The newest commits that HEAD shares with a branch. There are several once both merged a third. */
const mergeBases = (root: string, ref: string) =>
  execute(root, ['merge-base', '--all', 'HEAD', ref]).pipe(
    Effect.map(({ output }) => output.split('\n').filter(Boolean)),
  );

export const mergeBase = (root: string, ref: string): FromGit<string | undefined> =>
  Effect.map(mergeBases(root, ref), ([commit]) => commit);

const isIn = (root: string, commit: string, ref: string) =>
  execute(root, ['merge-base', '--is-ancestor', commit, ref]).pipe(
    Effect.map(({ code }) => code === 0),
  );

const countSince = (root: string, commit: string) =>
  git(root, ['rev-list', '--count', commit + '..HEAD']).pipe(Effect.map(Number));

export const readPresent = Effect.fn('readPresent')(function* (root: string, name: string) {
  const refs = refsOf(name);
  const listed = yield* git(root, ['for-each-ref', '--format=%(refname)', ...refs]);
  const present = listed.split('\n').filter((ref) => refs.includes(ref));

  // A local branch can be named like one on a remote, such as `origin/topic`.
  return present.includes('refs/heads/' + name)
    ? present.filter((ref) => ref !== 'refs/remotes/' + name)
    : present;
});

/**
 * Where this branch left another one, here or on a remote, whichever is closer to HEAD. Commits of
 * the default branch do not count, because both can have merged them.
 */
export const findLive = Effect.fn('findLive')(function* (
  root: string,
  defaultRef: string,
  present: readonly string[],
) {
  const found = yield* Effect.forEach(present, (ref) => mergeBases(root, ref));

  const commits = yield* Effect.filter(new Set(found.flat()), (commit) =>
    Effect.map(isIn(root, commit, defaultRef), (isShared) => !isShared),
  );

  const counted = yield* Effect.forEach(commits, (commit) =>
    Effect.map(countSince(root, commit), (count) => ({ commit, count })),
  );

  return counted.toSorted((one, other) => one.count - other.count)[0]?.commit;
});

/** A branch that is rewritten or deleted takes its commits along, but this branch still has them. */
const findCommit = Effect.fn('findCommit')(function* (
  root: string,
  live: string | undefined,
  last: string | undefined,
) {
  if (last === undefined || last === live || !(yield* isIn(root, last, 'HEAD'))) {
    return live;
  }

  const isNewer = live === undefined || (yield* isIn(root, live, last));

  return isNewer ? last : live;
});

/** Tells whether another branch is in the default one now, or only shares nothing with this one. */
const isParentMerged = Effect.fn('isParentMerged')(function* (
  root: string,
  defaultRef: string,
  { present, last }: { readonly present: readonly string[]; readonly last: string | undefined },
) {
  // It can be deleted once it was merged. One that is still there can have more commits than these.
  if (present.length === 0) {
    return last !== undefined && (yield* isIn(root, last, defaultRef));
  }

  const shared = yield* Effect.filter(present, (ref) => isIn(root, ref, defaultRef));

  // It can be rewritten since the last time, with an old copy left here or on the remote.
  return last === undefined ? shared.length === present.length : shared.length > 0;
});

/**
 * The newest commit that a branch had before it was rewritten and that this one still has. Only the
 * log of this repository knows, so a fresh clone finds none.
 */
const findFork = Effect.fn('findFork')(function* (
  root: string,
  defaultRef: string,
  present: readonly string[],
) {
  const isApart = (ref: string) => Effect.map(isIn(root, ref, defaultRef), (isShared) => !isShared);

  // A branch without commits of its own can have handed them over to this one.
  const rewritten = yield* Effect.filter(present, isApart);

  const found = yield* Effect.forEach(rewritten, (ref) =>
    execute(root, ['merge-base', '--fork-point', ref, 'HEAD']),
  );

  const commits = found.map(({ output }) => firstLine(output)).filter(Boolean);
  const [commit] = yield* Effect.filter(commits, isApart);

  return commit;
});

/** Says that the default branch was merged into this one, but not into the parent. */
const findMixed = Effect.fn('findMixed')(function* (
  root: string,
  usual: string | undefined,
  commit: string,
) {
  const isMixed = usual !== undefined && !(yield* isIn(root, usual, commit));

  return isMixed ? { note: { kind: 'mixed' } as const } : {};
});

/** Finds the commit to compare with, or nothing when HEAD shares none with the default branch. */
export const findBase = Effect.fn('findBase')(function* (
  root: string,
  defaultRef: string,
  asked: AskedBase | undefined,
): Effect.fn.Return<FoundBase | undefined, ReviewError, ChildProcessSpawner.ChildProcessSpawner> {
  const usual = yield* mergeBase(root, defaultRef);

  if (!asked || asked.isOff === true) {
    return usual === undefined ? undefined : { commit: usual };
  }

  const { name } = asked;
  const present = yield* readPresent(root, name);
  const live = yield* findLive(root, defaultRef, present);
  // While they share commits, an older one can have been handed over to this branch.
  const isNew = asked.commit === undefined && live === undefined;
  const fork = isNew ? yield* findFork(root, defaultRef, present) : undefined;
  const last = asked.commit ?? fork;
  const commit = yield* findCommit(root, live, last);
  const isUsual = commit === undefined || (yield* isIn(root, commit, defaultRef));

  if (!isUsual) {
    const isGone = present.length === 0;
    const isEarlier = commit !== live;
    const earlier = { note: { kind: 'earlier', commit, isGone } as const };
    const note = isEarlier ? earlier : yield* findMixed(root, usual, commit);

    return { commit, chosen: { name, commit }, ...note };
  }

  if (usual === undefined) {
    return undefined;
  }

  const isMerged = yield* isParentMerged(root, defaultRef, { present, last });

  return { commit: usual, left: { name, isMerged } };
});

/** Finds the base again and again, but only when a branch moved since the last time. */
const watchBase = (root: string, defaultRef: string, asked: AskedBase | undefined) => {
  let last: { readonly key: string; readonly found: FoundBase | undefined } | undefined;

  const find = Effect.gen(function* () {
    const refs = [defaultRef, ...(asked ? refsOf(asked.name) : [])];
    const format = '--format=%(objectname) %(refname)';
    // Without a commit yet, it has no name to give.
    const readHead = execute(root, ['rev-parse', 'HEAD']);

    const [head, listed] = yield* Effect.all(
      [readHead, git(root, ['for-each-ref', format, ...refs])],
      { concurrency: 'unbounded' },
    );

    const key = head.output + listed;

    if (last?.key !== key) {
      last = { key, found: yield* findBase(root, defaultRef, asked) };
    }

    return last.found;
  });

  return { find, readLast: () => last?.found };
};

/**
 * Settles which branch the review compares with. What it returns finds the commit again, with this
 * one as the last, so that a branch that is rewritten meanwhile changes nothing.
 */
export const settleBase = Effect.fn('settleBase')(function* (
  root: string,
  defaultRef: string,
  asked: AskedBase | undefined,
): Effect.fn.Return<
  {
    readonly find: FromGit<FoundBase | undefined>;
    /** What it found the last time, without asking Git. */
    readonly readLast: () => FoundBase | undefined;
    readonly left?: FoundBase['left'];
  },
  ReviewError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  if (!asked || asked.isOff === true) {
    return watchBase(root, defaultRef, undefined);
  }

  const found = yield* findBase(root, defaultRef, asked);
  const isRefused = found?.left !== undefined && asked.before?.isOff !== true;
  const kept = isRefused ? yield* findBase(root, defaultRef, asked.before) : undefined;

  return {
    ...watchBase(root, defaultRef, found?.chosen ?? kept?.chosen),
    ...(found?.left ? { left: found.left } : {}),
  };
});
