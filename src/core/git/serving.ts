import { Buffer } from 'node:buffer';

import { Effect, FileSystem, Semaphore, Stream } from 'effect';
import { ChildProcess } from 'effect/process';

import { changedLines, withQuiet } from '../changedLines.ts';
import { gitEnvironment } from '../gitEnvironment.ts';
import { pictureAddress } from '../pictures.ts';
import { matchLimit, pageBatchLimit, ReviewError } from '../review.ts';
import type { ComparedLines, HiddenLines, PageResult, SearchedFiles, Side } from '../review.ts';
import { isSearchable, textPattern } from '../textPattern.ts';
import { nameLinks } from './nameLinks.ts';
import { writeNewFile } from './newFile.ts';
import { contextPage, indexOldFile, openedIn } from './oldFile.ts';
import type { OldFile } from './oldFile.ts';
import type { Files } from './orderFiles.ts';
import type { Slice } from './pages/pager.ts';
import type { PatchIndex, Quiet } from './pages/pages.ts';
import { addQuiet } from './pages/quietDiff.ts';
import { eachPart, fillFrom, readPage, readPatch } from './pages/snapshot.ts';
import { execute, git } from './run.ts';
import { searchDiff } from './searching/searchDiff.ts';
import { similarEdits } from './searching/similarEdits.ts';
import { unchangedFiles } from './unchangedFiles.ts';
import { linesOf, versionsIn } from './versions.ts';

/** A diff that Git wrote to a file, and where its content comes from. */
interface Captured {
  /** The repository that holds the old versions. */
  readonly root: string;
  /** The folder that holds the new pictures. */
  readonly top: string;
  /** The commit or tree that the diff starts from. */
  readonly base: string;
  /** Where copies of files go. */
  readonly folder: string;
  readonly files: Files;
  readonly slices: Slice[];
  readonly target: string;
  /** The diff without whitespace changes, and where it is. */
  readonly quiet: { readonly target: string; readonly index: PatchIndex | undefined };
}

const previews = (file: PatchIndex['files'][number]) =>
  file.markdown === true || file.image === true;

const pictureLimit = 8_388_608;
const picturesLimit = 134_217_728;

/**
 * Copies the changed pictures, so a later edit cannot reach an open review. One that cannot be read
 * only loses its preview.
 */
const capturePictures = Effect.fn('capturePictures')(function* (
  top: string,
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

    const source = top + '/' + file.path;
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

/** Answers what the window asks about a diff, without reading the working files again. */
export const serve = Effect.fn('serve')(function* ({
  root,
  top,
  base,
  folder,
  files,
  slices,
  target,
  quiet,
}: Captured) {
  const fs = yield* FileSystem.FileSystem;
  const pictures = yield* capturePictures(top, folder, files);
  const wholePatch = yield* fs.open(target, { flag: 'r' });
  const quietPatch = yield* fs.open(quiet.target, { flag: 'r' });
  const firstQuiet = slices.length;

  const unchanged = unchangedFiles({ root, base, files, slices });

  const snapshot = {
    slices,
    fileOf: (page: number) =>
      page < firstQuiet ? wholePatch : (unchanged.fileOf(page) ?? quietPatch),
  };

  if (quiet.index) {
    yield* addQuiet(files, quiet.index, snapshot);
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

    const object = base + ':' + (file.from ?? file.path);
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

        // The next request empties the copy, so read it before that one can start.
        const lines = yield* copying.withPermit(
          Effect.andThen(copyOldFile(root, copy, file), readLines(copy.target)),
        );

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

  const oneSided = new Set(['A', '?', 'D']);
  let comparisons = 0;

  const findSimilar = Effect.fn('findSimilar')(
    function* ({ index: id, lines, files: others, quiet: hides }: typeof ComparedLines.Type) {
      const comparison = ++comparisons;
      const hiding = new Set(hides);
      const drawnOf = (file: number) => (hiding.has(file) ? files[file]?.quiet : undefined);

      return yield* similarEdits(snapshot, {
        file: id,
        lines,
        // Only a file with two versions has lines that replaced others.
        files: others.filter((file) => !oneSided.has(files[file]?.status ?? '')),
        limit: matchLimit,
        isCurrent: () => comparison === comparisons,
        drawn: (file) => drawnOf(file) ?? files[file],
      });
    },
    Effect.mapError((error) => new ReviewError({ message: error.message })),
  );

  const findName = nameLinks({
    root,
    base,
    files,
    listUnchanged: unchanged.list,
    readVersions,
  });

  const readOldPicture = Effect.fn('readOldPicture')(function* (path: string) {
    const object = base + ':' + path;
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
    readPage: (page: number) => readPage(snapshot, page),
    readPages,
    readBase,
    readPicture,
    readOldFile,
    readHidden,
    readChanges,
    readVersions,
    searchText,
    findSimilar,
    findName,
    findUnchanged: unchanged.find,
    openUnchanged: unchanged.open,
  };
});
