import { Buffer, isUtf8 } from 'node:buffer';
import { readlink } from 'node:fs/promises';
import { resolve } from 'node:path';

import { Effect, Predicate, Semaphore, Stream, FileSystem } from 'effect';
import type { Scope } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { changedLines, withQuiet } from '../changedLines.ts';
import { byReadingOrder, classify } from '../fileGroups.ts';
import { gitEnvironment } from '../gitEnvironment.ts';
import { readLagottoFile } from '../lagottoFile.ts';
import { matchLimit, pageBatchLimit, ReviewError } from '../review.ts';
import type { HiddenLines, PageResult, SearchedFiles, Side } from '../review.ts';
import { isSearchable, textPattern } from '../textPattern.ts';
import { writeNewFile } from './newFile.ts';
import { contextPage, indexOldFile, openedIn } from './oldFile.ts';
import type { OldFile } from './oldFile.ts';
import { indexPatch, readNames } from './pages.ts';
import type { PatchIndex, Quiet } from './pages.ts';
import { pictureAddress } from './pictures.ts';
import { addQuiet } from './quietDiff.ts';
import { searchDiff } from './searchDiff.ts';
import { eachPart, fillFrom, readPage, readPatch } from './snapshot.ts';
import { linesOf, versionsIn } from './versions.ts';

interface Capture {
  readonly index: PatchIndex;
  readonly output: FileSystem.File;
  offset: number;
}

const execute = Effect.fn('execute')(
  function* (root: string, args: string[], input?: string) {
    const stdin = input === undefined ? 'ignore' : Stream.encodeText(Stream.make(input));

    const child = yield* ChildProcess.make('git', ['-C', root, '-c', 'color.ui=false', ...args], {
      ...gitEnvironment,
      stdin,
      stderr: 'ignore',
    });

    const chunks = yield* Stream.runCollect(child.stdout);
    const bytes = Buffer.concat(chunks);
    const output = bytes.toString('utf8');
    const code = yield* child.exitCode;

    return { code, output, bytes, valid: isUtf8(bytes) };
  },
  Effect.scoped,
  Effect.mapError((error) => {
    const message = Predicate.isTagged(error.reason, 'NotFound')
      ? 'Git is missing. Install Git and restart Lagotto.'
      : error.message;

    return new ReviewError({ message });
  }),
);

const git = Effect.fn('git')(function* (root: string, args: string[], message?: string) {
  const result = yield* execute(root, args);

  if (result.code !== 0) {
    return yield* new ReviewError({ message: message ?? 'Git could not read the changes.' });
  }

  return result.output;
});

const options = [
  '-c',
  'diff.suppressBlankEmpty=false',
  '-c',
  'core.quotePath=true',
  '-c',
  // Without it, Git lists files that were only touched but writes no patch for them.
  'diff.autoRefreshIndex=true',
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
const quoteName = (name: string) => {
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

const generatedAttribute = 'linguist-generated';

const generatedValues = new Map([
  ['set', true],
  ['true', true],
  ['unset', false],
  ['false', false],
]);

const previews = (file: PatchIndex['files'][number]) =>
  file.markdown === true || file.image === true;

const pictureLimit = 8_388_608;
const picturesLimit = 134_217_728;

/**
 * Copies the changed pictures, so a later edit cannot reach an open review. One that cannot be read
 * only loses its preview.
 */
const capturePictures = Effect.fn('capturePictures')(function* (
  root: string,
  folder: string,
  files: PatchIndex['files'],
) {
  const fs = yield* FileSystem.FileSystem;
  const copies = new Map<number, string>();
  let total = 0;

  for (const [index, file] of files.entries()) {
    if (file.picture !== true || file.status === 'D') {
      continue;
    }

    const source = root + '/' + file.path;
    const copy = folder + '/picture-' + index;
    const room = Math.min(pictureLimit, picturesLimit - total);

    const size = yield* fs.stat(source).pipe(
      Effect.map((info) => Number(info.size)),
      Effect.tap((bytes) => (bytes > room ? Effect.void : fs.copyFile(source, copy))),
      Effect.orElseSucceed(() => Infinity),
    );

    if (size <= room) {
      copies.set(index, copy);
      total += size;
    }
  }

  return copies;
});

/**
 * What marks of viewed files belong to, and the repository. Without a branch, marks belong to the
 * worktree.
 */
const readPlace = Effect.fn('readPlace')(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const head = yield* execute(root, ['symbolic-ref', '--quiet', 'HEAD']);

  // Git answers 1 without a branch.
  if (head.code > 1) {
    return yield* new ReviewError({ message: 'Git could not read the branch.' });
  }

  // A name need not be UTF-8, and decoding could make two of them the same.
  const branch = head.valid ? head.output.slice(0, -1) : head.bytes.toString('hex');

  const readFolder = Effect.fnUntraced(function* (which: string) {
    const folder = (yield* git(root, ['rev-parse', which])).slice(0, -1);

    return yield* fs.realPath(resolve(root, folder));
  });

  const shared = yield* readFolder('--git-common-dir');
  const repository = branch === '' ? yield* readFolder('--absolute-git-dir') : shared;

  return { place: { repository, branch }, repository: shared };
});

const attributeFields = 3;

const readGenerated = Effect.fn('readGenerated')(function* (root: string, paths: string[]) {
  const marked = new Map<string, boolean>();

  if (paths.length === 0) {
    return marked;
  }

  const result = yield* execute(
    root,
    ['check-attr', '-z', '--stdin', generatedAttribute],
    paths.join('\0') + '\0',
  );

  if (result.code !== 0) {
    return yield* new ReviewError({ message: 'Git could not read the file attributes.' });
  }

  // Each record is the path, the attribute and its value.
  const fields = result.output.split('\0');

  for (let index = 0; index + 2 < fields.length; index += attributeFields) {
    const value = generatedValues.get(fields[index + 2] ?? '');

    if (value !== undefined) {
      marked.set(fields[index] ?? '', value);
    }
  }

  return marked;
});

// Selecting and copying across files relies on page numbers that rise down the screen.
const orderFiles = (index: PatchIndex, marked: ReadonlyMap<string, boolean>) => {
  const slices: PatchIndex['slices'] = [];

  const take = ({ first, pages }: { first: number; pages: readonly number[] }) => {
    const start = slices.length;

    for (const slice of index.slices.slice(first, first + pages.length)) {
      slices.push(slice);
    }

    return start;
  };

  const files = index.files
    .map((file) => ({ ...file, ...classify(file.path, marked.get(file.path)) }))
    .toSorted(byReadingOrder);

  for (const file of files) {
    file.first = take(file);
  }

  for (const file of files) {
    if (file.unified) {
      file.unified = { ...file.unified, first: take(file.unified) };
    }
  }

  return { files, slices };
};

type Files = ReturnType<typeof orderFiles>['files'];

const headingsIn = (group: Files[number]['group'], diff: Pick<Quiet, 'gaps' | 'headings'> = {}) => {
  const { gaps = [], headings = [] } = diff;
  // Git takes any line that starts with a letter for a heading, and prose is full of those.
  const named = group === 'docs' ? [] : headings;

  return named.map((bytes, gap) => {
    const [old = 1, , lines = 0] = gaps[gap] ?? [];

    return { before: old + lines, bytes };
  });
};

const copyOldFile = Effect.fn('copyOldFile')(function* (
  root: string,
  { object, target }: { object: string; target: string },
  file: Files[number],
) {
  const fs = yield* FileSystem.FileSystem;
  const output = yield* fs.open(target, { flag: 'w' });

  const child = yield* ChildProcess.make('git', ['-C', root, 'cat-file', 'blob', object], {
    ...gitEnvironment,
    stderr: 'ignore',
  });

  const whole = indexOldFile(headingsIn(file.group, file));
  const quiet = file.quiet && indexOldFile(headingsIn(file.group, file.quiet));

  yield* Stream.runForEach(child.stdout, (chunk) => {
    whole.push(chunk);
    quiet?.push(chunk);

    return output.writeAll(chunk);
  });

  if ((yield* child.exitCode) !== 0) {
    return yield* new ReviewError({ message: 'Git could not read the old version.' });
  }

  return { ...whole.finish(), quietHeadings: quiet?.finish().headings };
}, Effect.scoped);

const captureDiff = Effect.fn('captureDiff')(
  function* (root: string, into: Capture, args: string[], names?: string[] | 'listed') {
    const { index, output } = into;

    const child = yield* ChildProcess.make(
      'git',
      ['-C', root, '-c', 'color.ui=false', ...options, ...args],
      { ...gitEnvironment, stderr: 'ignore' },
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

        parser = indexPatch(header.entries, index.files, index.slices, into.offset);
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

const capturePatch = Effect.fn('capturePatch')(function* (
  { index, output, ...into }: Capture,
  names: string[],
  data: Buffer,
) {
  const parser = indexPatch(names, index.files, index.slices, into.offset);

  parser.push(data);
  yield* output.writeAll(data);

  return parser.finish();
});

const unreadable = () => new ReviewError({ message: 'Cannot read an untracked file.' });

const readUntracked = Effect.fn('readUntracked')(function* (
  root: string,
  into: Capture,
  path: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const { files, slices } = into.index;
  const absolute = root + '/' + path;
  const info = yield* fs.lstat(absolute).pipe(Effect.mapError(unreadable));

  if (info.type === 'SymbolicLink') {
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

  yield* captureDiff(root, into, ['--no-index', '--', '/dev/null', operand], ['?', path]);

  if (files.length === before) {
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
const captureUntracked = Effect.fn('captureUntracked')(function* (
  root: string,
  into: Capture,
  path: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const { files } = into.index;
  const before = files.length;

  const standIn = Effect.gen(function* () {
    if (path.includes(replacement) || (yield* fs.exists(root + '/' + path))) {
      into.offset = yield* capturePatch(into, ['?', path], unreadablePatch(path));
    }
  });

  yield* readUntracked(root, into, path).pipe(
    // Any other error is about Git or the snapshot, not the file. Once part of the file is in the
    // snapshot, nothing can stand in for it.
    Effect.catchIf(
      (error) => Predicate.isTagged(error, 'ReviewError') && files.length === before,
      () => standIn,
    ),
  );
});

const build = Effect.fn('build')(
  function* (directory: string) {
    const fs = yield* FileSystem.FileSystem;
    const folder = yield* fs.makeTempDirectoryScoped();
    const index: PatchIndex = { files: [], slices: [] };
    const quiet: PatchIndex = { files: [], slices: [] };
    const target = folder + '/snapshot';
    const quietTarget = folder + '/quiet';

    const location = yield* git(
      directory,
      ['rev-parse', '--show-toplevel'],
      'This path is not a Git repository.',
    );

    const root = location.slice(0, -1);
    const remote = yield* execute(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
    // A full ref, so a tag with the same short name cannot stand in for the branch.
    const baseRef = remote.code === 0 ? remote.output.trim() : 'refs/heads/main';
    const base = baseRef.replace(/^refs\/(?:remotes|heads)\//u, '');

    const ancestor = yield* git(
      root,
      ['merge-base', 'HEAD', baseRef],
      'No common base found with ' + base + '.',
    );

    const branch = yield* git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    const { place, repository } = yield* readPlace(root);

    const hasQuiet = yield* Effect.scoped(
      Effect.gen(function* () {
        // A checkout-local temp directory can hold snapshots from several live reviews.
        yield* fs.writeFileString(folder + '/.gitignore', '*\n');
        const output = yield* fs.open(target, { flag: 'w' });
        const whole: Capture = { index, output, offset: 0 };
        const hiding = yield* fs.open(quietTarget, { flag: 'w' });

        const hide = captureDiff(root, { index: quiet, output: hiding, offset: 0 }, [
          '--find-renames',
          '--ignore-all-space',
          // Git's own choice takes many seconds on a long file with edits all over.
          '--patience',
          // Other files show the same lines either way.
          '--diff-filter=MR',
          '-p',
          ancestor.trim(),
          '--',
        ]);

        // At the same time, so that a file is seldom edited between the two.
        const [, isQuietRead] = yield* Effect.all(
          [
            captureDiff(
              root,
              whole,
              ['--find-renames', '--no-abbrev', '--raw', '-z', '-p', ancestor.trim(), '--'],
              'listed',
            ),
            // Without it, the review is still whole and only hides nothing.
            hide.pipe(
              Effect.as(true),
              Effect.orElseSucceed(() => false),
            ),
          ],
          { concurrency: 'unbounded' },
        );

        const others = yield* git(root, ['ls-files', '--others', '--exclude-standard', '-z']);

        for (const path of others.split('\0').filter(Boolean)) {
          yield* captureUntracked(root, whole, path);
        }

        return isQuietRead;
      }),
    );

    const paths = index.files.map((file) => file.path);
    const { files, slices } = orderFiles(index, yield* readGenerated(root, paths));

    const lagottoFile = yield* readLagottoFile((args) => execute(root, args), {
      ref: baseRef,
      base,
      paths,
    });

    const pictures = yield* capturePictures(root, folder, files);
    const wholePatch = yield* fs.open(target, { flag: 'r' });
    const quietPatch = yield* fs.open(quietTarget, { flag: 'r' });
    const firstQuiet = slices.length;

    const snapshot = {
      slices,
      fileOf: (page: number) => (page < firstQuiet ? wholePatch : quietPatch),
    };

    if (hasQuiet) {
      yield* addQuiet(files, quiet, snapshot);
    }

    const readPages = Effect.fn('readPages')(function* (indices: readonly number[]) {
      if (indices.length > pageBatchLimit) {
        return yield* new ReviewError({ message: 'Too many pages requested.' });
      }

      return yield* Effect.forEach(
        indices,
        (page): Effect.Effect<typeof PageResult.Type> =>
          readPage(snapshot, page).pipe(
            Effect.match({
              onFailure: (error) => ({ ok: false as const, message: error.message }),
              onSuccess: (text) => ({ ok: true as const, text }),
            }),
          ),
        { concurrency: 'unbounded' },
      );
    });

    const readChanges = Effect.fn('readChanges')(
      function* (id: number) {
        const file = files[id];

        if (!file) {
          return yield* new ReviewError({ message: 'Unknown file.' });
        }

        const read = Effect.fnUntraced(function* (pages: Pick<Quiet, 'first' | 'pages'>) {
          const changes = changedLines();

          yield* eachPart(snapshot, pages, changes.read);

          return changes.finish();
        });

        const whole = yield* read(file);

        return file.quiet ? withQuiet(whole, yield* read(file.quiet)) : whole;
      },
      Effect.mapError((error) => new ReviewError({ message: error.message })),
    );

    const readBase = Effect.fn('readBase')(function* (id: number) {
      const file = files[id];

      const unavailable = new ReviewError({
        message: 'Markdown or image preview unavailable. Use source.',
      });

      const maxPages = 96;

      if (!file || !previews(file) || file.pages.length > maxPages) {
        return yield* unavailable;
      }

      const limit = 524_288;
      const parts = slices.slice(file.first, file.first + file.pages.length);

      const bytes = parts.flatMap((slice) => slice.spans).reduce((sum, span) => sum + span.size, 0);

      if (bytes > limit || !parts.some((slice) => slice.additions + slice.deletions > 0)) {
        return yield* unavailable;
      }

      if (file.status === 'A' || file.status === '?') {
        return '';
      }

      const object = ancestor.trim() + ':' + (file.from ?? file.path);
      const size = Number(yield* git(root, ['cat-file', '-s', object]));

      if (size > limit) {
        return yield* unavailable;
      }

      const blob = yield* execute(root, ['cat-file', 'blob', object]);

      if (blob.code !== 0 || !blob.valid) {
        return yield* unavailable;
      }

      return blob.output;
    });

    const oldFiles = new Map<number, OldFile>();
    const copying = Semaphore.makeUnsafe(1);
    const oldCopy = (id: number) => folder + '/old-' + id;

    /** One at a time, so two requests for the same file never write its copy together. */
    const copyOnce = Effect.fn('copyOnce')(
      function* (id: number) {
        const file = files[id];
        const known = oldFiles.get(id);

        if (known) {
          return known;
        }

        if (file?.gaps === undefined || file.old === undefined) {
          return yield* new ReviewError({ message: 'This file has no hidden lines.' });
        }

        const copied = yield* copyOldFile(root, { object: file.old, target: oldCopy(id) }, file);

        oldFiles.set(id, copied);

        return copied;
      },
      (effect) => copying.withPermit(effect),
    );

    const openOldFile = Effect.fn('openOldFile')(function* (id: number) {
      return oldFiles.get(id) ?? (yield* copyOnce(id));
    });

    const readOldFile = Effect.fn('readOldFile')(
      function* (id: number) {
        const { starts, headings, quietHeadings } = yield* openOldFile(id);
        const lines = starts.length - 1;

        return { lines, headings, ...(quietHeadings ? { quietHeadings } : {}) };
      },
      Effect.mapError((error) => new ReviewError({ message: error.message })),
    );

    const newFiles = new Map<number, readonly number[]>();
    const building = Semaphore.makeUnsafe(1);
    const newCopy = (id: number) => folder + '/new-' + id;

    /** Builds the new version from the old one and the patch, because the working file can be newer. */
    const openNewFile = Effect.fn('openNewFile')(
      function* (id: number) {
        const { starts } = yield* openOldFile(id);
        const known = newFiles.get(id);
        const file = files[id];

        if (known || !file) {
          return known ?? [];
        }

        const from = { path: oldCopy(id), starts };
        const built = yield* writeNewFile(from, newCopy(id), yield* readPatch(snapshot, file));

        newFiles.set(id, built);

        return built;
      },
      (effect) => building.withPermit(effect),
    );

    const openHidden = Effect.fn('openHidden')(function* (id: number, isNew: boolean) {
      const starts = isNew ? yield* openNewFile(id) : (yield* openOldFile(id)).starts;
      const path = isNew ? newCopy(id) : oldCopy(id);
      const copy = yield* fs.open(path, { flag: 'r' });

      return { starts, isNew, copy };
    });

    /**
     * Reads hidden lines as a page. They are the same in both versions, except for whitespace that is
     * hidden too. Then the new version has them.
     */
    const readHidden = Effect.fn('readHidden')(
      function* ({ index: id, old, next, lines, quiet: isQuiet = false }: HiddenLines) {
        if (isQuiet && !files[id]?.quiet) {
          return yield* new ReviewError({ message: 'The file hides no whitespace changes.' });
        }

        const { starts, copy } = yield* openHidden(id, isQuiet);
        const first = isQuiet ? next : old;
        const start = starts[first - 1];
        const end = starts[first - 1 + lines];

        if (start === undefined || end === undefined) {
          return yield* new ReviewError({ message: 'The file has no such lines.' });
        }

        const part = Buffer.alloc(end - start);

        if ((yield* fillFrom(copy, part, start)) !== part.length) {
          return yield* new ReviewError({ message: 'Cannot read the hidden lines.' });
        }

        return contextPage(part.toString('utf8'), { old, next, lines });
      },
      Effect.scoped,
      Effect.mapError((error) => new ReviewError({ message: error.message })),
    );

    // Keep a byte order mark, as the window does. Effect leaves it out when it reads a string.
    const readLines = Effect.fn('readLines')(function* (path: string) {
      const bytes = yield* fs.readFile(path);
      const text = Buffer.from(bytes).toString('utf8');

      return linesOf(text);
    });

    /** Reads all lines of both versions of a file. */
    const readVersions = Effect.fn('readVersions')(
      function* (id: number) {
        const file = files[id];

        if (!file) {
          return yield* new ReviewError({ message: 'Unknown file.' });
        }

        // The patch of an added or deleted file has all of its lines.
        if (file.old === undefined) {
          return versionsIn(yield* readPatch(snapshot, file));
        }

        if (file.gaps === undefined) {
          const patch = yield* readPatch(snapshot, file);

          // Git shows no lines of a binary file.
          if (/^(?:Binary files|GIT binary patch)/mu.test(patch.toString('latin1'))) {
            return { old: [], new: [] };
          }

          // Only the name or the mode changed.
          const copy = { object: file.old, target: oldCopy(id) };

          yield* copying.withPermit(copyOldFile(root, copy, file));
          const lines = yield* readLines(oldCopy(id));

          return { old: lines, new: lines };
        }

        yield* openNewFile(id);

        return {
          old: yield* readLines(oldCopy(id)),
          new: yield* readLines(newCopy(id)),
        };
      },
      Effect.mapError((error) => new ReviewError({ message: error.message })),
    );

    let searches = 0;

    const searchText = Effect.fn('searchText')(
      function* (query: string, where: typeof SearchedFiles.Type) {
        const search = ++searches;

        if (!isSearchable(query)) {
          return { lines: [], more: false, hidden: 0 };
        }

        const asked = new Map(where.opened.map(({ index: id, lines }) => [id, lines]));
        const hiding = new Set(where.quiet);
        const drawnOf = (id: number) => (hiding.has(id) ? files[id]?.quiet : undefined);

        const openOpened = Effect.fn('openOpened')(function* (id: number) {
          const lines = asked.get(id) ?? [];
          const quietDiff = drawnOf(id);
          const { gaps = [] } = quietDiff ?? files[id] ?? {};

          if (lines.length === 0 || gaps.length === 0) {
            return undefined;
          }

          const { copy, ...version } = yield* openHidden(id, quietDiff !== undefined);

          return { copy, ranges: openedIn(version, gaps, lines) };
        });

        const pattern = textPattern(query);

        const find = (some: readonly number[], limit: number) =>
          searchDiff(snapshot, {
            pattern,
            files: some,
            limit,
            isCurrent: () => search === searches,
            drawn: (id) => drawnOf(id) ?? files[id],
            opened: openOpened,
          });

        const found = yield* find(where.files, matchLimit);
        // One match says enough about a hidden file.
        const looks = yield* Effect.forEach(where.hidden, (file) => find([file], 0));

        return { ...found, hidden: looks.filter(({ more }) => more).length };
      },
      Effect.mapError((error) => new ReviewError({ message: error.message })),
    );

    const readOldPicture = Effect.fn('readOldPicture')(function* (path: string) {
      const object = ancestor.trim() + ':' + path;
      const size = Number(yield* git(root, ['cat-file', '-s', object]));

      if (size > pictureLimit) {
        return new Uint8Array();
      }

      const blob = yield* execute(root, ['cat-file', 'blob', object]);

      return blob.code === 0 ? blob.bytes : new Uint8Array();
    });

    /** An image address, or nothing for the side where the file does not exist. */
    const readPicture = Effect.fn('readPicture')(
      function* (id: number, side: typeof Side.Type) {
        const file = files[id];
        const unavailable = new ReviewError({ message: 'Picture unavailable.' });

        if (file?.picture !== true) {
          return yield* unavailable;
        }

        const absent = side === 'before' ? ['A', '?'] : ['D'];

        if (absent.includes(file.status)) {
          return '';
        }

        const copy = pictures.get(id);

        if (side === 'after' && copy === undefined) {
          return yield* unavailable;
        }

        const bytes =
          side === 'after' && copy !== undefined
            ? yield* fs.readFile(copy)
            : yield* readOldPicture(file.from ?? file.path);

        return pictureAddress(bytes) ?? (yield* unavailable);
      },
      Effect.mapError((error) => new ReviewError({ message: error.message })),
    );

    return {
      branch: branch.trim(),
      base,
      ...(lagottoFile === undefined ? {} : { lagottoFile }),
      /** The checkout, which the paths of the files start from. */
      root,
      place,
      repository,
      files,
      readPage: (page: number) => readPage(snapshot, page),
      readPages,
      readBase,
      readPicture,
      readOldFile,
      readHidden,
      readChanges,
      readVersions,
      searchText,
    };
  },
  Effect.mapError((error) => new ReviewError({ message: error.message })),
);

export const readReview = (
  directory: string,
): Effect.Effect<
  Effect.Success<ReturnType<typeof build>>,
  ReviewError,
  Scope.Scope | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> => build(directory);
