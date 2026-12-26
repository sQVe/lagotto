import { basename, dirname, join, resolve } from 'node:path';

import { Effect, FileSystem, Option, Predicate } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { ListedBranch, ReviewError } from '../../review.ts';
import { readDefault } from '../base/base.ts';
import { execute, git } from '../run.ts';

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

const second = 1000;

/** Git runs once in each worktree, and somebody can have hundreds of them. */
const atOnce = { concurrency: 12 };

const linesOf = (output: string) => output.split('\n').filter(Boolean);

/** Only text that decodes can name a folder or a branch again later. */
const isText = (text: string) => !text.includes('\uFFFD');

/** Git can refuse a bare repository that it finds by itself, but not one that is named. */
const named = ['--git-dir=.'];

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

const listWorktrees = Effect.fn('listWorktrees')(function* ({ repository, opened }: Known) {
  const files = yield* FileSystem.FileSystem;

  const listed = yield* git(
    repository,
    [...named, 'worktree', 'list', '--porcelain', '-z'],
    'Git could not list the worktrees.',
  );

  const records = listed.split('\0\0');

  // A review goes by the real path, and a folder that is gone has none. Git still lists a locked one
  // that lost its link, where it would find the repository around it.
  const found = yield* Effect.forEach(
    records.flatMap(readRecord),
    (worktree) =>
      Effect.gen(function* () {
        const folder = yield* files.realPath(worktree.folder);

        if (folder !== repository) {
          yield* files.access(join(folder, '.git'));
        }

        return { ...worktree, folder };
      }).pipe(Effect.option),
    atOnce,
  );

  const there = found.flatMap(Option.toArray);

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

/** The folders of the worktrees that are there. */
export const listFolders = (known: Known): FromGit<readonly string[]> =>
  Effect.map(listWorktrees(known), (worktrees) => worktrees.map(({ folder }) => folder));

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

/** When a file was last changed. Deleting one changes the folder that it was in. */
const readChanged = (path: string): Effect.Effect<number, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((files) => files.stat(path)),
    Effect.map(({ mtime }) => Option.getOrUndefined(mtime)?.getTime() ?? 0),
    Effect.catchIf(
      ({ reason }) => Predicate.isTagged(reason, 'NotFound') && dirname(path) !== path,
      () => readChanged(dirname(path)),
    ),
    Effect.orElseSucceed(() => 0),
  );

/** How many letters Git puts before each path to say what happened to it. */
const statusLength = 3;

/** When each file with an edit that is not committed was last changed. */
const readEdits = Effect.fn('readEdits')(function* (folder: string) {
  // A renamed file would have a second path, without the letters. The time of a new folder does not
  // follow the files in it, so list those.
  const args = ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'];
  const { code, output } = yield* execute(folder, args);
  const listed = code === 0 ? output.split('\0').filter(Boolean) : [];

  return yield* Effect.forEach(
    listed,
    (line) => readChanged(folder + '/' + line.slice(statusLength)),
    atOnce,
  );
});

const nameOf = (folder: string, branch = '') => {
  const name = branch.replace(/^refs\/heads\//u, '');

  return name !== '' && isText(name) ? name : basename(folder);
};

/** The worktrees with what tells whether they matter to the reader now. */
export const listBranches: (known: Known) => FromGit<readonly ListedBranch[]> = Effect.fn(
  'listBranches',
)(function* (known) {
  const { repository } = known;
  const { ref } = yield* readDefault(repository, named);

  const [worktrees, branches, ahead] = yield* Effect.all(
    [listWorktrees(known), readBranches(repository, ref), readAhead(repository, ref)],
    { concurrency: 'unbounded' },
  );

  const detached = worktrees.filter(({ branch }) => branch === undefined);

  const times = yield* readTimes(
    repository,
    detached.map(({ commit }) => commit),
  );

  const describe = Effect.fnUntraced(function* ({ folder, commit, branch }: Worktree) {
    const edits = yield* readEdits(folder);
    const listed = branches.get(branch ?? '');
    const committed = listed?.committed ?? times.get(commit) ?? 0;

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
      changed: edits.reduce((last, time) => Math.max(last, time), committed),
      made: yield* readChanged(folder + '/.git'),
    };
  });

  return yield* Effect.forEach(worktrees, describe, atOnce);
});
