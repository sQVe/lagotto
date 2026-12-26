import { Effect } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { ReviewError } from '../../review.ts';
import { diffOptions } from '../capture.ts';
import { execute, git } from '../run.ts';

type FromGit<A> = Effect.Effect<A, ReviewError, ChildProcessSpawner.ChildProcessSpawner>;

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
}

/** A branch that the reader does not compare with now, but may want again. */
export const putAside = (asked: AskedBase | undefined): PutAside | undefined => {
  const { name, commit, isOff } = asked?.before ?? asked ?? {};

  return name !== undefined && commit !== undefined && isOff === true
    ? { name, commit, isOff }
    : undefined;
};

const firstLine = (output: string) => output.trim();
const shorten = (ref: string) => ref.replace(/^refs\/(?:remotes|heads)\//u, '');
/** The name of a branch, without the remote that everyone shares. */
const nameOf = (ref: string) => shorten(ref.replace(/^refs\/remotes\/origin\//u, ''));

const refsOf = (name: string) =>
  ['heads/', 'remotes/origin/', 'remotes/'].map((folder) => 'refs/' + folder + name);

/** The default branch. */
export const readDefault = Effect.fn('readDefault')(function* (root: string) {
  const remote = yield* execute(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  // A full ref, so a tag with the same short name cannot stand in for the branch.
  const ref = remote.code === 0 ? firstLine(remote.output) : 'refs/heads/main';

  return { ref, name: shorten(ref) };
});

/** The newest commits that HEAD shares with a branch. There are several once both merged a third. */
const mergeBases = (root: string, ref: string) =>
  execute(root, ['merge-base', '--all', 'HEAD', ref]).pipe(
    Effect.map(({ output }) => output.split('\n').filter(Boolean)),
  );

const mergeBase = (root: string, ref: string) =>
  Effect.map(mergeBases(root, ref), ([commit]) => commit);

const isIn = (root: string, commit: string, ref: string) =>
  execute(root, ['merge-base', '--is-ancestor', commit, ref]).pipe(
    Effect.map(({ code }) => code === 0),
  );

const countSince = (root: string, commit: string) =>
  git(root, ['rev-list', '--count', commit + '..HEAD']).pipe(Effect.map(Number));

const readPresent = Effect.fn('readPresent')(function* (root: string, name: string) {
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
const findLive = Effect.fn('findLive')(function* (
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
  // It can be deleted once it was merged.
  if (last !== undefined && (yield* isIn(root, last, defaultRef))) {
    return true;
  }

  const shared = yield* Effect.filter(present, (ref) => isIn(root, ref, defaultRef));

  // It can be rewritten since the last time, with an old copy left here or on the remote.
  return last === undefined
    ? present.length > 0 && shared.length === present.length
    : shared.length > 0;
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

/** Finds the commit to compare with, or nothing when HEAD shares none with the default branch. */
const findBase = Effect.fn('findBase')(function* (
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
    return { commit, chosen: { name, commit } };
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

  return Effect.gen(function* () {
    const refs = [defaultRef, ...(asked ? refsOf(asked.name) : [])];
    const format = '--format=%(objectname) %(refname)';
    // Without a commit yet, it has no name to give.
    const { output: head } = yield* execute(root, ['rev-parse', 'HEAD']);
    const key = head + (yield* git(root, ['for-each-ref', format, ...refs]));

    if (last?.key !== key) {
      last = { key, found: yield* findBase(root, defaultRef, asked) };
    }

    return last.found;
  });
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
  { readonly find: FromGit<FoundBase | undefined>; readonly left?: FoundBase['left'] },
  ReviewError,
  ChildProcessSpawner.ChildProcessSpawner
> {
  if (!asked || asked.isOff === true) {
    return { find: watchBase(root, defaultRef, undefined) };
  }

  const found = yield* findBase(root, defaultRef, asked);
  const isRefused = found?.left !== undefined && asked.before?.isOff !== true;
  const kept = isRefused ? yield* findBase(root, defaultRef, asked.before) : undefined;

  return {
    find: watchBase(root, defaultRef, found?.chosen ?? kept?.chosen),
    ...(found?.left ? { left: found.left } : {}),
  };
});

/** How many files the diff with a commit would have. */
const countFiles = Effect.fn('countFiles')(function* (root: string, commit: string) {
  const diff = [...diffOptions, '--find-renames', '--name-only', '-z', commit, '--'];

  const [changed, others] = yield* Effect.all(
    [git(root, diff), git(root, ['ls-files', '--others', '--exclude-standard', '-z'])],
    { concurrency: 'unbounded' },
  );

  return (changed + others).split('\0').length - 1;
});

/** The branches to compare with. */
export const listBases = Effect.fn('listBases')(function* (
  root: string,
  { ref, name }: { readonly ref: string; readonly name: string },
  asked: AskedBase | undefined,
) {
  const format = '--format=%(refname)%00%(symref)';
  const sorted = ['--sort=-committerdate', format, 'refs/heads', 'refs/remotes'];

  const [listed, head, usual, found] = yield* Effect.all(
    [
      git(root, ['for-each-ref', ...sorted]),
      execute(root, ['symbolic-ref', '--quiet', 'HEAD']),
      mergeBase(root, ref),
      findBase(root, ref, asked && { ...asked, isOff: false }),
    ],
    { concurrency: 'unbounded' },
  );

  const parent = found?.chosen;
  const shown = new Set([nameOf(ref), nameOf(firstLine(head.output)), parent?.name]);

  const names = listed.split('\n').flatMap((line) => {
    const [branch = '', target] = line.split('\0');
    const isListed = branch !== '' && target === '';

    // Another name that is not valid text would read as the same one.
    return isListed && !branch.includes('\uFFFD') ? [nameOf(branch)] : [];
  });

  const count = (commit: string) => countFiles(root, commit);

  return {
    ...(parent ? { parent: { name: parent.name, files: yield* count(parent.commit) } } : {}),
    default: { name, files: usual === undefined ? 0 : yield* count(usual) },
    others: Array.from(new Set(names)).filter((other) => !shown.has(other)),
  };
});
