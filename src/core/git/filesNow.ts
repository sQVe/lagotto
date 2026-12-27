import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, lstat, readlink, rm, stat, utimes } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { Effect, Option, Semaphore } from 'effect';

import { ReviewError } from '../review.ts';
import type { FoundChanges } from '../review.ts';

type Run<R> = (
  args: string[],
  /** Another copy of the index to use. */
  index?: string,
) => Effect.Effect<{ readonly code: number; readonly bytes: Buffer }, ReviewError, R>;

/** A path with one character for each byte, because it need not be UTF-8. */
type BytePath = string;

/** Both versions of a file that differs from the base. */
interface FileState {
  /** The mode and the id in the base. */
  readonly before: string;
  readonly mode: string;
  /** The id of the new version, when Git has it. */
  readonly id: string | undefined;
  /** Stands for the bytes on the disk. */
  readonly bytes: string | undefined;
}

/** What decides the diff: the branch, and the files that differ from the base. */
interface FilesNow {
  /** The full name of the branch, or nothing without one. */
  readonly branch: string;
  /** What to call the branch or the commit. */
  readonly name: string;
  /** The files are half done until it ends. */
  readonly isRebasing: boolean;
  /** Without a common base, the files say nothing. */
  readonly hasBase: boolean;
  /** A file that Git stopped tracking is there twice, as deleted and as new. */
  readonly files: ReadonlyMap<BytePath, readonly FileState[]>;
  /** What Git reads for the diff, so also the files that were only touched. */
  readonly seen: ReadonlyMap<BytePath, Seen>;
}

/** Finds the commit to compare with, if there is one. */
type FindBase<R> = Effect.Effect<string | undefined, ReviewError, R>;

interface FileWatch<R> {
  readonly read: (findBase: FindBase<R>) => Effect.Effect<FilesNow, ReviewError, R>;
  /** Copies the index as it is now and gives the path. The next copy with the same name replaces it. */
  readonly copyIndex: (name: string) => Effect.Effect<string, ReviewError>;
}

/** What a file is on the disk, and when it was last changed. */
interface Seen {
  readonly mode: string;
  /** Differs after a file was written again or put back, also with the same bytes. */
  readonly stamp: string;
  readonly bytes: string;
}

interface Entry {
  readonly path: BytePath;
  readonly oldMode: string;
  readonly newMode: string;
  readonly oldId: string;
  readonly newId: string;
}

const linkMode = '120000';
const submoduleMode = '160000';
const noMode = '000000';
const executable = 0o100n;
const looksAtOnce = 32;
/** Git takes paths as arguments, whose number has a limit. */
const pathsAtOnce = 200;
const oneSecond = 1000;

/**
 * Makes `git diff` leave out files that were only touched. It notes them in the index, so give it a
 * copy. Without the last option, it writes a part of a split index to the repository all the same.
 */
export const refreshCopy = ['-c', 'diff.autoRefreshIndex=true', '-c', 'core.splitIndex=false'];

const encode = (path: BytePath) => Buffer.from(path, 'latin1');
const decode = (path: BytePath) => encode(path).toString();
const splitNames = (output: string) => output.split('\0').slice(0, -1);
const isUnknown = (id: string) => /^0+$/u.test(id);

const attempt = <A>(read: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: read,
    catch: (error) => new ReviewError({ message: String(error) }),
  });

const readEntries = (output: string): Entry[] => {
  const parts = splitNames(output);

  return parts.flatMap((fields, place) => {
    const [oldMode = '', newMode = '', oldId = '', newId = ''] = fields.slice(1).split(' ');

    // Every other part is the path of the fields before it.
    return place % 2 === 0
      ? [{ path: parts[place + 1] ?? '', oldMode, newMode, oldId, newId }]
      : [];
  });
};

/** Whether Git has to compare a file with the base, because only its size or times say it changed. */
const isUnsure = ({ oldMode, newMode, newId }: Entry) =>
  oldMode === newMode && newMode !== submoduleMode && isUnknown(newId);

const hashFile = async (place: Buffer, signal: AbortSignal) => {
  const hash = createHash('sha1');

  await pipeline(createReadStream(place), hash, { signal });

  return hash.digest('hex');
};

/** Reads again and again how the files differ from the base, at little cost. */
export const fileWatch = Effect.fn('fileWatch')(function* <R>(
  {
    top,
    findFolded,
    scratch,
  }: {
    /** The folder that the paths of the files start from. */
    readonly top: string;
    /** Finds the files whose changes the branch hides from Git. */
    readonly findFolded: (
      base: string,
      paths: readonly string[],
    ) => Effect.Effect<readonly string[], ReviewError, R>;
    readonly scratch: string;
  },
  run: Run<R>,
): Effect.fn.Return<FileWatch<R>, ReviewError, R> {
  /** What took reading a file, until its size or times change. */
  const known = new Map<BytePath, Seen>();
  /** Whether a file differs from a version in the base, for the same time. */
  const compared = new Map<BytePath, { readonly versions: string; readonly differs: boolean }>();

  const read = Effect.fnUntraced(function* (args: string[], index?: string) {
    const { code, bytes } = yield* run(args, index);

    return code === 0
      ? bytes.toString('latin1')
      : yield* new ReviewError({ message: 'Git could not check the files.' });
  });

  const readLine = (args: string[]) => Effect.map(read(args), (output) => output.slice(0, -1));

  const [gitFolder, fileMode] = yield* Effect.all(
    [
      readLine(['rev-parse', '--absolute-git-dir']),
      run(['config', '--type=bool', 'core.fileMode']),
    ],
    { concurrency: 'unbounded' },
  );

  const ignoresMode = fileMode.bytes.toString().trim() === 'false';

  const isInGitFolder = (name: string) =>
    Effect.isSuccess(attempt(() => access(encode(gitFolder + '/' + name))));

  const isRebasing = Effect.map(
    Effect.all([isInGitFolder('rebase-merge'), isInGitFolder('rebase-apply')]),
    (found) => found.includes(true),
  );

  const look = Effect.fnUntraced(function* (path: BytePath) {
    const place = Buffer.concat([Buffer.from(top + '/'), encode(path)]);
    const info = yield* attempt(() => lstat(place, { bigint: true }));
    const stamp = [info.size, info.mtimeNs, info.ctimeNs, info.ino, info.mode].join(' ');
    const last = known.get(path);

    if (last?.stamp === stamp) {
      return last;
    }

    const isRunnable = !ignoresMode && (info.mode & executable) !== 0n;
    let mode = isRunnable ? '100755' : '100644';
    let bytes = 'no file';

    if (info.isSymbolicLink()) {
      mode = linkMode;
      bytes = 'link to ' + (yield* attempt(() => readlink(place, 'latin1')));
    } else if (info.isFile()) {
      const hash = attempt((signal) => hashFile(place, signal));

      // One that cannot be read counts by its size and times.
      bytes = yield* Effect.orElseSucceed(hash, () => stamp);
    }

    const seen = { mode, stamp, bytes };

    known.set(path, seen);

    return seen;
  });

  /** Leaves out a file that is gone. */
  const lookAll = Effect.fnUntraced(function* (paths: readonly BytePath[]) {
    const lookAt = (path: BytePath) =>
      Effect.map(Effect.option(look(path)), (found) => [path, found] as const);

    const seen = yield* Effect.forEach(paths, lookAt, { concurrency: looksAtOnce });

    return new Map(
      seen.flatMap(([path, found]) => (Option.isSome(found) ? [[path, found.value] as const] : [])),
    );
  });

  const readHead = (path: BytePath) => {
    const folder = top + '/' + decode(path);

    return Effect.orElseSucceed(readLine(['-C', folder, 'rev-parse', 'HEAD']), () => '');
  };

  const diff = ['--raw', '--no-renames', '--no-abbrev', '--ignore-submodules=dirty', '-z'];

  /** `git diff` locks and rewrites the index, which would stop the Git commands of others. */
  const copyIndex = Effect.fnUntraced(function* (name: string) {
    // Git would look for a relative path from the repository, and find no index there.
    const copy = resolve(scratch, name);
    const hasIndex = yield* isInGitFolder('index');

    yield* attempt(async () => {
      await rm(copy, { force: true });

      // Git takes a missing index for an empty one, and so it does with the copy.
      if (!hasIndex) {
        return;
      }

      const index = encode(gitFolder + '/index');
      const { mtimeMs } = await stat(index);
      const second = Math.floor(mtimeMs / oneSecond);

      await copyFile(index, copy);
      // Git reads the files that are as new as the index, whose times cannot tell of an edit.
      await utimes(copy, second, second);
    });

    return copy;
  });

  /** Finds files that Git calls the same, although it has other code for them than the base. */
  const readFolded = Effect.fnUntraced(function* (base: string, names: readonly string[]) {
    const found = yield* findFolded(base, names);
    const folded = new Set(found);

    if (folded.size === 0) {
      return folded;
    }

    // Code that is only on the disk never gets into a commit, and Git soon forgets that it is there.
    const staged = yield* read(['diff-index', '--cached', '--name-only', '-z', base, '--']);
    const differing = splitNames(staged).filter((path) => folded.has(decode(path)));

    return new Set(differing);
  });

  /** Leaves out the files that were only touched. Git compares them, since it can change line endings. */
  const withoutTouched = Effect.fnUntraced(function* (
    base: string,
    entries: readonly Entry[],
    seen: ReadonlyMap<BytePath, Seen>,
  ) {
    const versionsOf = ({ path, oldId }: Entry) => oldId + ' ' + seen.get(path)?.stamp;
    const isCompared = (entry: Entry) => compared.get(entry.path)?.versions === versionsOf(entry);
    const unsure = entries.filter(isUnsure);
    const left = unsure.filter((entry) => !isCompared(entry));

    if (left.length > 0) {
      const names = left.map(({ path }) => decode(path));
      const isText = !names.some((name) => name.includes('\uFFFD'));
      const only = isText && names.length <= pathsAtOnce ? names : [];
      const compare = [...refreshCopy, '--literal-pathspecs', 'diff', ...diff, base, '--', ...only];
      const output = yield* read(compare, yield* copyIndex('check.index'));
      const listed = readEntries(output);
      const differing = new Set(listed.map(({ path }) => path));
      const folded = yield* readFolded(base, names);

      for (const entry of left) {
        const { path } = entry;

        compared.set(path, {
          versions: versionsOf(entry),
          differs: differing.has(path) || folded.has(path),
        });
      }
    }

    return entries.filter(
      (entry) => !isUnsure(entry) || compared.get(entry.path)?.differs === true,
    );
  });

  const readDifferences = Effect.fnUntraced(function* (findBase: FindBase<R>) {
    const base = yield* findBase;
    const files = new Map<BytePath, FileState[]>();

    if (base === undefined) {
      return { hasBase: false, files, seen: new Map<BytePath, Seen>() };
    }

    const [listed, others] = yield* Effect.all(
      [
        read(['diff-index', ...diff, base, '--']),
        read(['ls-files', '--others', '--exclude-standard', '-z']),
      ],
      { concurrency: 'unbounded' },
    );

    // A repository inside this one is listed as a folder, and so is it in the review.
    const isFolder = (path: BytePath) => path.endsWith('/');
    const folders = splitNames(others).filter(isFolder);
    const untracked = splitNames(others).filter((path) => !isFolder(path));
    const entries = readEntries(listed);
    const present = entries.filter(({ newMode }) => newMode !== noMode);
    const seen = yield* lookAll([...present.map(({ path }) => path), ...untracked]);

    const add = (path: BytePath, state: FileState) => {
      files.set(path, [...(files.get(path) ?? []), state]);
    };

    for (const entry of yield* withoutTouched(base, entries, seen)) {
      const { path, oldMode, oldId, newMode, newId } = entry;
      const isModule = newMode === submoduleMode;
      const ownId = isUnknown(newId) ? undefined : newId;
      // Git gives no id for a submodule on another commit than the one staged.
      const id = isModule ? (ownId ?? (yield* readHead(path))) : ownId;
      const bytes = isModule ? undefined : seen.get(path)?.bytes;

      add(path, { before: oldMode + ' ' + oldId, mode: newMode, id, bytes });
    }

    for (const path of untracked) {
      const found = seen.get(path);

      if (found) {
        const { mode, bytes } = found;

        add(path, { before: noMode + ' ' + '0'.repeat(base.length), mode, id: undefined, bytes });
      }
    }

    for (const path of folders) {
      add(path, { before: noMode, mode: submoduleMode, id: undefined, bytes: undefined });
    }

    return { hasBase: true, files, seen };
  });

  const readBranch = Effect.fnUntraced(function* () {
    const head = yield* run(['symbolic-ref', '--quiet', 'HEAD']);
    const branch = head.code === 0 ? head.bytes.toString('latin1').slice(0, -1) : '';
    const commit = branch === '' ? yield* readLine(['rev-parse', '--short', 'HEAD']) : '';
    const name = decode(branch).replace(/^refs\/heads\//u, '');

    return { branch, name: branch === '' ? commit : name };
  });

  // Two windows can ask at once, but they share the copy of the index.
  const looking = Semaphore.makeUnsafe(1);

  return {
    copyIndex,
    read: Effect.fnUntraced(function* (findBase: FindBase<R>) {
      // A rebase can start or end while the files are read.
      const wasRebasing = yield* isRebasing;

      const [head, differences] = yield* Effect.all([readBranch(), readDifferences(findBase)], {
        concurrency: 'unbounded',
      });

      return {
        ...head,
        ...differences,
        isRebasing: wasRebasing || (yield* isRebasing),
      };
    }, looking.withPermits(1)),
  };
});

/** The paths of the files that differ. */
export const pathsOf = ({ files }: FilesNow): readonly string[] => Array.from(files.keys(), decode);

/** Git has no id for a file before it is staged, and then only its bytes tell. */
const isSameState = (one: FileState, other: FileState) => {
  const isSameStart = one.before === other.before && one.mode === other.mode;
  const hasIds = one.id !== undefined && other.id !== undefined;

  return isSameStart && (hasIds ? one.id === other.id : one.bytes === other.bytes);
};

const areSame = (before: readonly FileState[] = [], now: readonly FileState[] = []) =>
  before.length === now.length &&
  before.every((state, place) => {
    const other = now[place];

    return other !== undefined && isSameState(state, other);
  });

/** Stands for what the diff of each file is made of, in a few characters. */
export const versionIds = ({
  files,
}: FilesNow): ((file: { readonly path: string; readonly from?: string }) => string) => {
  const byName = new Map(Array.from(files, ([path, states]) => [decode(path), states]));

  return ({ path, from }) => {
    const states = [path, from ?? path].flatMap((name) => byName.get(name) ?? []);
    const parts = states.flatMap(({ before, mode, id, bytes }) => [before, mode, bytes ?? id]);

    return createHash('sha1').update(parts.join('\0')).digest('base64url');
  };
};

/** Finds which files of a review changed since the files were read before it. */
export const compareFiles = (
  before: FilesNow,
  now: FilesNow,
  reviewed: readonly { readonly path: string; readonly from?: string }[],
): FoundChanges => {
  const paths = new Set([...before.files.keys(), ...now.files.keys()]);

  const changed = Array.from(paths).filter(
    (path) => !areSame(before.files.get(path), now.files.get(path)),
  );

  const changedNames = new Set(changed.map(decode));
  const namesNow = new Set(Array.from(now.files.keys(), decode));
  const names = new Set(reviewed.flatMap(({ path, from }) => [path, from ?? path]));

  const files = reviewed.flatMap(({ path, from }, index) => {
    const isChanged = [path, from ?? path].some((name) => changedNames.has(name));

    return isChanged ? [{ index, differs: namesNow.has(path) }] : [];
  });

  return {
    ...(now.branch === before.branch ? {} : { branch: now.name }),
    files,
    added: Array.from(changedNames).filter((name) => !names.has(name)).length,
  };
};
