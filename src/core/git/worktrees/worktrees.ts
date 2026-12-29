import { hash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';

import { Effect, FileSystem, Option, Predicate } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { ListedBranch, ReviewError } from '../../review.ts';
import { readDefault } from '../base/base.ts';
import { execute, findTop, git } from '../run.ts';
import { readPlace, readRepository } from './place.ts';

interface Worktree {
  readonly folder: string;
  readonly commit: string;
  /** The full name of the branch, or nothing without one. */
  readonly branch: string | undefined;
}

/** A repository by its shared Git folder, with the checkouts that were read. */
interface Known {
  readonly repository: string;
  readonly opened: ReadonlySet<string>;
}

type FromGit<A> = Effect.Effect<
  A,
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
>;

interface FoundBranch extends Omit<ListedBranch, 'comments' | 'seen'> {
  readonly state: string;
  /** What its marks, comments and visits belong to, or nothing when Git cannot say. */
  readonly place: { readonly repository: string; readonly branch: string } | undefined;
}

const second = 1000;

/** Git runs once in each worktree, and somebody can have hundreds of them. */
const atOnce = { concurrency: 12 };

const linesOf = (output: string) => output.split('\n').filter(Boolean);

/** Only text that decodes can name a folder or a branch again later. */
const isText = (text: string) => !text.includes('\uFFFD');

const placeOf = (repository: string, { folder, branch }: Pick<Worktree, 'folder' | 'branch'>) =>
  branch === undefined || !isText(branch)
    ? readPlace(folder).pipe(
        Effect.map(({ place }) => place),
        Effect.tapError(() =>
          Effect.logDebug('Git could not identify a worktree for comments and visits.'),
        ),
        Effect.orElseSucceed(() => undefined),
      )
    : Effect.succeed({ repository, branch });

/** Git can refuse a bare repository that it finds by itself, but not one that is named. */
export const named = ['--git-dir=.'];

/** Reads what Git says about one worktree, or nothing when it has no files to review. */
const readRecord = (record: string): readonly Worktree[] => {
  const lines = record.split('\0').map((line) => {
    const [name = '', ...value] = line.split(' ');

    return [name, value.join(' ')] as const;
  });

  const fields = new Map(lines);
  const folder = fields.get('worktree') ?? '';
  const isGone = fields.has('bare') || fields.has('prunable');
  const isOpenable = folder !== '' && isText(folder) && !isGone;

  return isOpenable
    ? [{ folder, commit: fields.get('HEAD') ?? '', branch: fields.get('branch') }]
    : [];
};

/**
 * Whether Git finds a repository from a folder. Asking for that starts no other program. A folder
 * that Git refuses is an error, and one that it names in a way that cannot be read is another one.
 */
export const isIn = (folder: string, repository: string): FromGit<boolean> =>
  readRepository(folder).pipe(
    Effect.map((now) => now === repository),
    // Asking for the top folder says why Git refuses this one.
    Effect.tapErrorTag('ReviewError', () => findTop(folder)),
    Effect.catchTag('PlatformError', () => Effect.succeed(false)),
  );

/** Whether a folder still belongs to a repository. Another one can have taken its place. */
export const isStillIn: (folder: string, repository: string) => FromGit<boolean> = Effect.fn(
  'isStillIn',
)(function* (folder, repository) {
  const files = yield* FileSystem.FileSystem;
  const isLinked = yield* Effect.orElseSucceed(files.exists(folder + '/.git'), () => false);

  // Without its link to the repository, Git finds the one around it instead.
  return isLinked && (yield* isIn(folder, repository));
});

/** Git names the Git folder itself for a submodule or a separate Git directory. */
const readCheckout = Effect.fn('readCheckout')(function* ({ repository, opened }: Known) {
  const files = yield* FileSystem.FileSystem;
  const { code, output } = yield* execute(repository, [...named, 'config', 'core.worktree']);
  const candidates = code === 0 ? [resolve(repository, output.slice(0, -1))] : opened;

  for (const folder of candidates) {
    const link = join(folder, '.git');
    const target = yield* execute(repository, [...named, 'rev-parse', '--resolve-git-dir', link]);

    if (target.code === 0 && target.output.slice(0, -1) === repository) {
      return yield* Effect.orElseSucceed(files.realPath(folder), () => undefined);
    }
  }

  return undefined;
});

/** The worktrees that Git lists and whose folders are there. */
const listRecords = Effect.fn('listRecords')(function* ({ repository, opened }: Known) {
  const files = yield* FileSystem.FileSystem;

  const listed = yield* git(
    repository,
    [...named, 'worktree', 'list', '--porcelain', '-z'],
    'Git could not list the worktrees.',
  );

  const records = listed.split('\0\0');

  // A review goes by the real path, and a folder that is gone has none.
  const found = yield* Effect.forEach(
    records.flatMap(readRecord),
    (worktree) =>
      files.realPath(worktree.folder).pipe(
        Effect.map((folder) => [{ ...worktree, folder }]),
        Effect.orElseSucceed(() => []),
      ),
    atOnce,
  );

  const there = found.flat();

  if (!there.some(({ folder }) => folder === repository)) {
    return there;
  }

  const outside = yield* readCheckout({ repository, opened });

  return there.flatMap((worktree) => {
    if (worktree.folder !== repository) {
      return [worktree];
    }

    return outside === undefined ? [] : [{ ...worktree, folder: outside }];
  });
});

/**
 * Finds the main worktree, or the Git folder of a repository without one. With its Git folder
 * elsewhere, Git names a folder that is no worktree.
 */
export const findMain: (repository: string) => FromGit<string | undefined> = Effect.fn('findMain')(
  function* (repository) {
    const listed = yield* git(
      repository,
      [...named, 'worktree', 'list', '--porcelain', '-z'],
      'Git could not list the worktrees.',
    );

    const [first = '', ...details] = (listed.split('\0\0')[0] ?? '').split('\0');
    const folder = first.slice('worktree '.length);

    if (details.includes('bare') || (yield* isStillIn(folder, repository))) {
      return folder;
    }

    return yield* readCheckout({ repository, opened: new Set() });
  },
);

/**
 * The worktrees that still belong to the repository. Git also lists a locked one that lost its link,
 * and one that another repository took the place of. It must not run there.
 */
const listWorktrees = Effect.fn('listWorktrees')(function* (known: Known) {
  const isThere = ({ folder }: Worktree) =>
    Effect.orElseSucceed(isStillIn(folder, known.repository), () => false);

  return yield* Effect.filter(yield* listRecords(known), isThere, atOnce);
});

/** Whether Git lists a folder as a worktree. Another repository can still have taken its place. */
export const isListed = (known: Known, folder: string): FromGit<boolean> =>
  Effect.map(listRecords(known), (worktrees) =>
    worktrees.some((worktree) => worktree.folder === folder),
  );

/** Finds the worktree of a branch, or nothing without one. */
export const findWorktree = (repository: string, branch: string): FromGit<string | undefined> =>
  Effect.map(
    listWorktrees({ repository, opened: new Set() }),
    (worktrees) => worktrees.find((worktree) => worktree.branch === 'refs/heads/' + branch)?.folder,
  );

/** The repository that lists a folder as a worktree, if it is one that Git may start programs in. */
export const findListed = Effect.fn('findListed')(function* <R>(
  folder: string,
  isTrusted: (repository: string) => Effect.Effect<boolean, never, R>,
) {
  const repository = yield* readRepository(folder);

  if (!(yield* isTrusted(repository))) {
    return undefined;
  }

  const known = { repository, opened: new Set([folder]) };

  return (yield* isListed(known, folder)) ? repository : undefined;
});

const readBranches = Effect.fn('readBranches')(function* (repository: string, defaultRef: string) {
  const fields = ['refname', 'committerdate:unix', 'upstream', 'upstream:track'];
  const format = '--format=' + fields.map((field) => '%(' + field + ')').join('%00');
  const listed = yield* git(repository, [...named, 'for-each-ref', format, 'refs/heads']);

  const branches = linesOf(listed).map((line) => {
    const [name = '', committed, upstream = '', track] = line.split('\0');
    const there = track === '[gone]' ? ('deleted' as const) : ('there' as const);
    // A branch can follow another one here, or the default one that it was made from.
    const isPushed = upstream.startsWith('refs/remotes/') && upstream !== defaultRef;
    const remote = isPushed ? there : ('none' as const);

    return [name, { committed: Number(committed) * second, remote }] as const;
  });

  return new Map(branches);
});

/** The branches with commits that the default one lacks, or nothing when Git finds no default one. */
const readAhead = Effect.fn('readAhead')(function* (repository: string, defaultRef: string) {
  const listing = [
    'for-each-ref',
    '--format=%(refname)',
    '--no-merged=' + defaultRef,
    'refs/heads',
  ];

  const { code, output } = yield* execute(repository, [...named, ...listing]);

  return code === 0 ? new Set(linesOf(output)) : undefined;
});

const isCommitAhead = (repository: string, commit: string, defaultRef: string) =>
  execute(repository, [...named, 'merge-base', '--is-ancestor', commit, defaultRef]).pipe(
    Effect.map(({ code }) => (code === 0 || code === 1 ? code === 1 : null)),
  );

/** When the commits were made that no branch says it of. */
const readTimes = Effect.fn('readTimes')(function* (
  repository: string,
  commits: readonly string[],
) {
  if (commits.length === 0) {
    return new Map<string, number>();
  }

  const args = [...named, 'log', '--no-walk', '--format=%H %ct', ...commits, '--'];
  const { output } = yield* execute(repository, args);

  const times = linesOf(output).map((line) => {
    const [commit = '', time] = line.split(' ');

    return [commit, Number(time) * second] as const;
  });

  return new Map(times);
});

/** When a file was last changed, or nothing when it is gone. */
const readTime = (path: string) =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((files) => files.stat(path)),
    Effect.map(({ mtime }) => Option.getOrUndefined(mtime)?.getTime() ?? 0),
    Effect.catchIf(
      ({ reason }) => Predicate.isTagged(reason, 'NotFound'),
      () => Effect.undefined,
    ),
    Effect.orElseSucceed(() => 0),
  );

/** When the folder that a deleted file was in last changed, which is when that happened or later. */
const readFolderTime = (path: string): Effect.Effect<number, never, FileSystem.FileSystem> =>
  Effect.flatMap(readTime(dirname(path)), (time) =>
    time === undefined && dirname(path) !== path
      ? readFolderTime(dirname(path))
      : Effect.succeed(time ?? 0),
  );

/** How many letters Git puts before each path to say what happened to it. */
const statusLength = 3;

/** The files with an edit that is not committed, and when each was last changed. */
const readEdits = Effect.fn('readEdits')(function* (folder: string) {
  // A renamed file would have a second path, without the letters. The time of a new folder does not
  // follow the files in it, so list those.
  const args = ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'];
  const { code, output } = yield* execute(folder, args);
  const listed = code === 0 ? output.split('\0').filter(Boolean) : [];

  return yield* Effect.forEach(
    listed,
    Effect.fnUntraced(function* (line) {
      const path = line.slice(statusLength);

      return { path, time: yield* readTime(folder + '/' + path) };
    }),
    atOnce,
  );
});

/**
 * Differs once the worktree holds something else. A time alone cannot tell, because a commit that
 * comes in can be old, and the folder of a deleted file changes with every file in it.
 */
const printOf = (
  commit: string,
  edits: readonly { readonly path: string; readonly time: number | undefined }[],
) => {
  // Staging a file changes where Git lists it.
  const lines = edits.map(({ path, time }) => JSON.stringify([path, time ?? null])).toSorted();

  return hash('sha256', [commit, ...lines].join('\n'));
};

/** What to compare with the `state` of a listed branch later. */
export const readState = Effect.fn('readState')(function* (folder: string) {
  const [commit, edits] = yield* Effect.all(
    [git(folder, ['rev-parse', 'HEAD']), readEdits(folder)],
    { concurrency: 'unbounded' },
  );

  return printOf(commit.trim(), edits);
});

const nameOf = (folder: string, branch = '') => {
  const name = branch.replace(/^refs\/heads\//u, '');

  return name !== '' && isText(name) ? name : basename(folder);
};

/** What to call the review of a worktree, and its branch. */
export const readName = Effect.fn('readName')(function* (folder: string) {
  const { branch } = (yield* readPlace(folder)).place;
  // Git can name a branch in a way that is no text, and that has no name to show.
  const name = branch.startsWith('refs/') ? branch : '';

  return { name: nameOf(folder, name), branch };
});

/** The worktrees with what tells whether they matter to the reader now. */
export const listBranches: (
  known: Known,
  /** The branch that the reader wants as the default one. */
  wanted?: string,
) => FromGit<readonly FoundBranch[]> = Effect.fn('listBranches')(function* (known, wanted) {
  const { repository } = known;
  const { ref } = yield* readDefault(repository, named, wanted);

  const [worktrees, branches, ahead] = yield* Effect.all(
    [listWorktrees(known), readBranches(repository, ref), readAhead(repository, ref)],
    { concurrency: 'unbounded' },
  );

  const detached = worktrees.filter(({ branch }) => branch === undefined);

  const commitTimes = yield* readTimes(
    repository,
    detached.map(({ commit }) => commit),
  );

  const describe = Effect.fnUntraced(function* ({ folder, commit, branch }: Worktree) {
    const edits = yield* readEdits(folder);
    const listed = branches.get(branch ?? '');
    const committed = listed?.committed ?? commitTimes.get(commit) ?? 0;

    const times = yield* Effect.forEach(edits, ({ path, time }) =>
      time === undefined ? readFolderTime(folder + '/' + path) : Effect.succeed(time),
    );

    const isAhead =
      branch === undefined
        ? yield* isCommitAhead(repository, commit, ref)
        : (ahead?.has(branch) ?? null);

    return {
      folder,
      name: nameOf(folder, branch),
      isDetached: branch === undefined,
      commit,
      isAhead,
      isEdited: edits.length > 0,
      remote: listed?.remote ?? 'none',
      changed: times.reduce((last, time) => Math.max(last, time), committed),
      made: (yield* readTime(folder + '/.git')) ?? 0,
      state: printOf(commit, edits),
      place: yield* placeOf(repository, { folder, branch }),
    };
  });

  return yield* Effect.forEach(worktrees, describe, atOnce);
});
