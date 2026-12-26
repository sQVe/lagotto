import { Buffer } from 'node:buffer';
import { readlink } from 'node:fs/promises';

import { Effect, FileSystem, Predicate, Schema, Stream } from 'effect';
import { ChildProcess } from 'effect/process';

import { gitEnvironment } from '../gitEnvironment.ts';
import { ReviewError } from '../review.ts';
import { refreshCopy } from './filesNow.ts';
import { indexPatch, readNames } from './pages/pages.ts';
import type { PatchIndex } from './pages/pages.ts';
import { git } from './run.ts';
import type { Place } from './run.ts';

/** What Git reads: the files on the disk, and a copy of the index. */
export interface Checkout extends Place {
  readonly indexFile: string;
}

/** The patch that is written, and what is known about it so far. */
export interface Capture {
  readonly index: PatchIndex;
  readonly output: FileSystem.File;
  offset: number;
  /** The first and last lines of the comments in each path, which get a stop. */
  readonly commented?: ReadonlyMap<string, ReadonlyMap<number, number>>;
}

/** What Git must do the same in each diff, whatever its settings say. */
export const diffOptions: readonly string[] = [
  '-c',
  'diff.suppressBlankEmpty=false',
  '-c',
  'core.quotePath=true',
  // Without it, Git lists files that were only touched but writes no patch for them.
  ...refreshCopy,
  'diff',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  // Overrides diff.noprefix and diff.mnemonicPrefix, like --default-prefix, which needs Git 2.41.
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--ignore-submodules=dirty',
  '--submodule=short',
  // The short form of an id grows with the repository, and marks of viewed files keep some.
  '--full-index',
];

/** Lists the files first, and then shows all changes. */
export const wholeOptions = ['--find-renames', '--no-abbrev', '--raw', '-z', '-p'];

/** Leaves out what only differs in whitespace. */
export const quietOptions = [
  '--find-renames',
  '--ignore-all-space',
  // Git's own choice takes many seconds on a long file with edits all over.
  '--patience',
  // Other files show the same lines either way.
  '--diff-filter=MR',
  '-p',
];

const escapes = new Map([
  ['\u0007', '\\a'],
  ['\b', '\\b'],
  ['\t', '\\t'],
  ['\n', '\\n'],
  ['\v', '\\v'],
  ['\f', '\\f'],
  ['\r', '\\r'],
  ['"', '\\"'],
  ['\\', '\\\\'],
]);

const octal = 8;
const octalLength = 3;

const quoteByte = (byte: number) => {
  const character = String.fromCharCode(byte);
  const code = '\\' + byte.toString(octal).padStart(octalLength, '0');

  return escapes.get(character) ?? (/[ -~]/u.test(character) ? character : code);
};

/** Writes a name as Git does in a diff, so a mark still counts once Git tracks the file. */
export const quoteName = (name: string): string => {
  const quoted = Array.from(Buffer.from(name), quoteByte).join('');

  return quoted === name ? name : '"' + quoted + '"';
};

/**
 * Stands in for an untracked file that cannot be read.
 * src/ui/DiffView/pages/pageRenderer/summary.ts looks for the words.
 */
const unreadablePatch = (path: string) =>
  Buffer.from(
    `diff --git ${quoteName('a/' + path)} ${quoteName('b/' + path)}\nThis file cannot be read.\n`,
    'latin1',
  );

// Git's names are decoded with this in place of bytes that are not UTF-8.
const replacement = '\uFFFD';

// Git's no-index comparison treats a directory symlink as a directory and looks for a child named null.
const linkPatch = (path: string, target: Buffer) => {
  // A target need not be UTF-8, and this keeps every byte. The names are plain ASCII once quoted.
  const link = target.toString('latin1');
  const source = quoteName('a/' + path);
  const destination = quoteName('b/' + path);
  const rows = link.split('\n');
  const ending = link.endsWith('\n') ? '' : '\\ No newline at end of file\n';

  if (!ending) {
    rows.pop();
  }

  const body = rows.map((row) => '+' + row + '\n').join('');

  return Buffer.from(
    `diff --git ${source} ${destination}\nnew file mode 120000\n--- /dev/null\n+++ ${destination}\n@@ -0,0 +1,${rows.length} @@\n${body}${ending}`,
    'latin1',
  );
};

/** A read that failed after a file or the branch changed, so another one can succeed. */
export class OutdatedRead extends Schema.TaggedError<
  OutdatedRead,
  { readonly brand: unique symbol }
>()('OutdatedRead', { message: Schema.String }) {}

/** Writes the output of a Git diff, and indexes it at the same time. */
export const captureDiff = Effect.fn('captureDiff')(
  function* (
    { root, top, indexFile }: Checkout,
    into: Capture,
    args: string[],
    names?: string[] | 'listed',
  ) {
    const { index, output } = into;

    const child = yield* ChildProcess.make(
      'git',
      // Without an index, Git takes the paths from the folder it runs in.
      ['-C', top, '--git-dir=' + root + '/.git', '-c', 'color.ui=false', ...diffOptions, ...args],
      {
        ...gitEnvironment,
        env: { ...gitEnvironment.env, GIT_INDEX_FILE: indexFile },
        stderr: 'ignore',
      },
    );

    const list: Uint8Array[] = [];

    let parser =
      names === 'listed' ? undefined : indexPatch(names, index.files, index.slices, into.offset);

    const consume = (chunk: Uint8Array) => {
      let data = chunk;

      if (!parser) {
        const header = readNames(list, chunk);

        if (!header) {
          return Effect.void;
        }

        parser = indexPatch(header, index.files, index.slices, into.offset);
        data = header.patch;
      }

      parser.push(data);

      return output.writeAll(data);
    };

    yield* Stream.runForEach(child.stdout, consume);

    const code = yield* child.exitCode;
    // Comparing two files without an index answers 1 when they differ.
    const differs = Array.isArray(names) && code === 1;

    if (code !== 0 && !differs) {
      return yield* new ReviewError({ message: 'Cannot read Git diff.' });
    }

    into.offset = parser?.finish() ?? into.offset;

    return into.offset;
  },
  (effect) => Effect.scoped(effect),
);

/** Writes a patch that is there already, and indexes it. */
export const capturePatch = Effect.fn('capturePatch')(function* (
  { index, output, ...into }: Capture,
  names: string[],
  data: Buffer,
) {
  const parser = indexPatch(names, index.files, index.slices, into.offset, into.commented);

  parser.push(data);
  yield* output.writeAll(data);

  return parser.finish();
});

const unreadable = () => new ReviewError({ message: 'Cannot read an untracked file.' });

const readUntracked = Effect.fn('readUntracked')(function* (
  checkout: Checkout,
  into: Capture,
  path: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const { files, slices } = into.index;
  const absolute = checkout.top + '/' + path;
  const info = yield* fs.lstat(absolute).pipe(Effect.mapError(unreadable));

  if (info.type === 'SymbolicLink') {
    // Effect reads a link as text, which would lose bytes that are not UTF-8.
    const link = yield* Effect.tryPromise({
      try: () => readlink(absolute, { encoding: 'buffer' }),
      catch: unreadable,
    });

    const names = [':000000 120000 0 0 ?', path];

    into.offset = yield* capturePatch(into, names, linkPatch(path, link));

    return;
  }

  const before = files.length;
  // Git reads a bare - as standard input, even after --.
  const operand = path === '-' ? './-' : path;

  yield* captureDiff(checkout, into, ['--no-index', '--', '/dev/null', operand], ['?', path]);

  // Git writes nothing for a folder with a repository of its own, whose name ends with a slash.
  if (files.length === before && path.endsWith('/')) {
    files.push({
      path,
      status: '?',
      first: slices.length,
      pages: [],
      additions: 0,
      deletions: 0,
    });
  }
});

/** Adds an untracked file. One that cannot be read says so, and one that is gone is left out. */
export const captureFile = Effect.fn('captureFile')(function* (
  checkout: Checkout,
  into: Capture,
  path: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const { files } = into.index;
  const before = files.length;

  const standIn = Effect.gen(function* () {
    if (path.includes(replacement) || (yield* fs.exists(checkout.top + '/' + path))) {
      into.offset = yield* capturePatch(into, ['?', path], unreadablePatch(path));
    }
  });

  yield* readUntracked(checkout, into, path).pipe(
    // Any other error is about Git or the snapshot, not the file. Once part of the file is in the
    // snapshot, nothing can stand in for it.
    Effect.catchIf(
      (error) => Predicate.isTagged(error, 'ReviewError') && files.length === before,
      () => Effect.void,
    ),
  );

  // Git also writes nothing for a file that it cannot open, and answers as if it had read one.
  if (files.length === before) {
    yield* standIn;
  }
});

export const captureUntracked = Effect.fn('captureUntracked')(function* (
  checkout: Checkout,
  into: Capture,
) {
  const listed = yield* git(
    checkout.root,
    ['ls-files', '--others', '--exclude-standard', '-z'],
    undefined,
    checkout.indexFile,
  );

  for (const path of listed.split('\0').filter(Boolean)) {
    yield* captureFile(checkout, into, path);
  }
});
