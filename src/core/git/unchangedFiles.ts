import { Buffer } from 'node:buffer';

import { Effect, Semaphore } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { classify } from '../fileGroups.ts';
import { findFiles } from '../findFiles.ts';
import { addNames, relatedTo } from '../relatedFiles.ts';
import type { NamedFiles } from '../relatedFiles.ts';
import { ReviewError, unchangedStatus } from '../review.ts';
import type { ReviewFile } from '../review.ts';
import { quoteName } from './capture.ts';
import type { Slice } from './pages/pager.ts';
import { indexPatch } from './pages/pages.ts';
import type { Entry } from './pages/pages.ts';
import type { Readable } from './pages/snapshot.ts';
import { execute, git } from './run.ts';
import { versionsIn } from './versions.ts';
import type { Versions } from './versions.ts';

type Opened = typeof ReviewFile.Type;

/** What reads other files of the project than those that changed. */
interface UnchangedFiles {
  /** Every path, with the name that Git has for its content. */
  readonly list: Effect.Effect<
    ReadonlyMap<string, string>,
    ReviewError,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly find: (
    query: string,
  ) => Effect.Effect<readonly string[], ReviewError, ChildProcessSpawner.ChildProcessSpawner>;
  /** What belongs to a file by its name, also when it changed. */
  readonly related: (
    path: string,
  ) => Effect.Effect<readonly string[], ReviewError, ChildProcessSpawner.ChildProcessSpawner>;
  readonly open: (
    path: string,
  ) => Effect.Effect<Opened, ReviewError, ChildProcessSpawner.ChildProcessSpawner>;
  /** Every line of a file, which is the same in both versions. */
  readonly read: (
    path: string,
  ) => Effect.Effect<Versions, ReviewError, ChildProcessSpawner.ChildProcessSpawner>;
  /** What holds a page that `open` added. */
  readonly fileOf: (page: number) => Readable | undefined;
}

/** More than anybody looks through, and as many as the list shows. */
const mostFound = 100;

const mostBytes = 5_242_880;

/** Git takes a file with an empty byte this early for a binary one. */
const checkedBytes = 8000;

const newline = 10;

/** Only regular files. A link has a path for its content, and a submodule has none. */
const entry = /^100\d{3} blob ([\da-f]+)\t(.+)$/su;

/** How many paths to compare before others get a turn. */
const searchedAtOnce = 2000;

const bestOf = (paths: readonly string[], query: string) => {
  const files = paths.map((path) => ({ path }));
  const found = findFiles(files, Array.from(files.keys()), query);

  return found.slice(0, mostFound).flatMap(({ index }) => files[index]?.path ?? []);
};

/** Writes a file as a diff in which every line is unchanged. */
const unchangedPatch = (path: string, content: Buffer): Buffer => {
  const names = quoteName('a/' + path) + ' ' + quoteName('b/' + path);
  const header = Buffer.from('diff --git ' + names + '\n', 'latin1');

  if (content.length === 0) {
    // src/ui/DiffView/pages/pageRenderer/summary.ts looks for the words.
    return Buffer.concat([header, Buffer.from('This file is empty.\n')]);
  }

  const parts: Buffer[] = [];
  const space = Buffer.from(' ');
  let lines = 0;

  for (let start = 0; start < content.length; lines++) {
    const found = content.indexOf(newline, start);
    const end = found === -1 ? content.length : found + 1;

    parts.push(space, content.subarray(start, end));
    start = end;
  }

  const range = '1,' + lines;
  const hunk = Buffer.from('@@ -' + range + ' +' + range + ' @@\n');
  const isEnded = content.at(-1) === newline;
  const note = isEnded ? '' : '\n\\ No newline at end of file\n';
  const ending = Buffer.from(note);

  return Buffer.concat([header, hunk, ...parts, ending]);
};

/**
 * Finds and opens files that the review leaves alone. They are read from the base, where they are the
 * same, so that a later edit cannot reach an open review.
 */
export const unchangedFiles = ({
  root,
  base,
  files,
  slices,
}: {
  readonly root: string;
  readonly base: string;
  readonly files: readonly Pick<Entry, 'path' | 'status' | 'from'>[];
  /** The pages of the review, to which it adds those of what it opens. */
  readonly slices: Slice[];
}): UnchangedFiles => {
  const listing = Semaphore.makeUnsafe(1);
  const naming = Semaphore.makeUnsafe(1);
  const opening = Semaphore.makeUnsafe(1);
  const opened = new Map<string, Opened>();
  const patches = new Map<string, Buffer>();
  const added: { readonly first: number; readonly file: Readable }[] = [];
  let known: ReadonlyMap<string, string> | undefined;
  const byName: NamedFiles = new Map();
  /** How many paths are in there. */
  let named = 0;

  const read = Effect.fn('listUnchanged')(function* () {
    if (known) {
      return known;
    }

    const output = yield* git(root, ['ls-tree', '-r', '-z', '--full-tree', base]);
    const listed = new Map<string, string>();

    for (const line of output.split('\0')) {
      const [, object, path] = entry.exec(line) ?? [];

      // Different names that are not valid text would read as the same one.
      const isText = path?.includes('\uFFFD') === false;

      if (object !== undefined && path !== undefined && isText) {
        listed.set(path, object);
      }
    }

    for (const { path, status, from } of files) {
      listed.delete(path);

      if (status === 'R' && from !== undefined) {
        listed.delete(from);
      }
    }

    known = listed;

    return listed;
  });

  const list = listing.withPermit(Effect.suspend(read));

  const nameAll = Effect.gen(function* () {
    const paths = [...files.map(({ path }) => path), ...(yield* list).keys()];

    // A reader who goes on to another file stops this, and the next lookup goes on from there.
    while (named < paths.length) {
      addNames(byName, paths.slice(named, named + searchedAtOnce));
      named += searchedAtOnce;
      yield* Effect.yieldNow;
    }
  });

  const load = Effect.fn('openUnchanged')(function* (path: string) {
    const before = opened.get(path);

    if (before) {
      return before;
    }

    const object = (yield* list).get(path);

    if (object === undefined) {
      return yield* new ReviewError({ message: 'This file is not in the base.' });
    }

    if (Number(yield* git(root, ['cat-file', '-s', object])) > mostBytes) {
      return yield* new ReviewError({ message: 'This file is too large to show.' });
    }

    const { code, bytes } = yield* execute(root, ['cat-file', 'blob', object]);

    if (code !== 0) {
      return yield* new ReviewError({ message: 'Git could not read this file.' });
    }

    if (bytes.subarray(0, checkedBytes).includes(0)) {
      return yield* new ReviewError({ message: 'This file is not text.' });
    }

    const patch = unchangedPatch(path, bytes);
    const entries: Entry[] = [];
    const parser = indexPatch([':100644 100644 0 0 ' + unchangedStatus, path], entries, slices, 0);

    parser.push(patch);
    parser.finish();

    const [indexed] = entries;

    if (!indexed) {
      return yield* Effect.die(new Error('The patch of an unchanged file has no entry.'));
    }

    const file: Readable = {
      read: (into, { position = 0 } = {}) =>
        Effect.sync(() => patch.copy(into, 0, Number(position))),
    };

    const { group } = classify(path);

    const shown = {
      path,
      status: unchangedStatus,
      group,
      first: indexed.first,
      pages: indexed.pages,
      additions: 0,
      deletions: 0,
    };

    added.push({ first: indexed.first, file });
    opened.set(path, shown);
    patches.set(path, patch);

    return shown;
  });

  return {
    list,
    find: Effect.fn('findUnchanged')(function* (query) {
      if (query.trim() === '') {
        return [];
      }

      const paths = Array.from((yield* list).keys());
      const best: string[] = [];

      for (let start = 0; start < paths.length; start += searchedAtOnce) {
        best.push(...bestOf(paths.slice(start, start + searchedAtOnce), query));
        // Lets the host answer others, and a newer search stop this one.
        yield* Effect.yieldNow;
      }

      return bestOf(best, query);
    }),
    related: (path) => Effect.map(naming.withPermit(nameAll), () => relatedTo(path, byName)),
    // One at a time, because the pages of a file follow each other.
    open: (path) => opening.withPermit(load(path)),
    read: (path) =>
      Effect.gen(function* () {
        yield* opening.withPermit(load(path));

        const patch = patches.get(path);

        return patch
          ? versionsIn(patch)
          : yield* Effect.die(new Error('A read file has no patch.'));
      }),
    fileOf: (page) => added.findLast(({ first }) => page >= first)?.file,
  };
};
