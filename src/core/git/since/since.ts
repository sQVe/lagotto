import { Buffer } from 'node:buffer';

import { Effect, FileSystem } from 'effect';
import type { Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import { diffOptions } from '../capture.ts';
import { indexPatch, readNames } from '../pages/pages.ts';
import type { PatchIndex } from '../pages/pages.ts';
import { execute } from '../run.ts';
import { linesOf } from '../versions.ts';
import type { CommentedFile } from './commented.ts';
import { lineMap } from './lineMap.ts';
import type { LineMap } from './lineMap.ts';
import { moveTree } from './moving.ts';
import { splitHunks, splitPatch } from './sections.ts';
import { openSince, sectionsOf } from './showing.ts';
import type { Diff, Listed, Whole } from './showing.ts';
import { makeScratch, takeSame, writeTree } from './trees.ts';
import type { Version } from './trees.ts';

interface Earlier extends Version {
  /** The commit that was checked out. */
  readonly head: string;
}

interface Opened {
  readonly whole: Whole;
  readonly now: Version;
  readonly folder: string;
  readonly scratch: string;
  readonly written: Effect.Success<ReturnType<typeof writeTree>>;
}

type Services = Scope.Scope | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;

const readListed = (entries: readonly string[]) => {
  const listed: Listed[] = [];

  for (let next = 0; next < entries.length;) {
    const entry = entries[next++] ?? '';
    const [, mode = '', old = '', object = '', kind = ''] = entry.split(' ');
    const status = kind.charAt(0);
    const from = entries[next++] ?? '';
    const path = status === 'R' || status === 'C' ? (entries[next++] ?? '') : from;

    listed.push({ path, from, status, mode, old, object });
  }

  return listed;
};

const sameLines: LineMap = {
  toAfter: (lines) => [...lines],
  toBefore: (lines) => [...lines],
  nearest: (line) => line,
};

/** Tells where the lines of a file went, or nothing when that is not a later version of the same one. */
const mapsOf = ({ listed, sections }: Diff) => {
  const changed = new Map<string, { readonly from: string; readonly own: readonly Buffer[] }>();
  let next = 0;

  for (const file of listed) {
    const own = sections.slice(next, next + sectionsOf(file));

    changed.set(file.path, { from: file.from, own });
    next += own.length;
  }

  return (from: string, path: string): LineMap | undefined => {
    const file = changed.get(path);

    if (!file) {
      return from === path ? sameLines : undefined;
    }

    const [section] = file.own;
    const isOther = file.from !== from || file.own.length > 1;

    return isOther || !section ? undefined : lineMap(splitHunks(section).hunks);
  };
};

const compareWith = Effect.fn('compareSince')(
  function* ({ whole, now, folder, scratch, written }: Opened, start: Earlier) {
    const { tree: after } = written;
    const earlier = yield* writeTree(scratch, start, folder + '/index');
    const isMoved = start.base !== now.base;

    const moved = isMoved
      ? yield* moveTree(scratch, earlier.tree, {
          from: start.base,
          to: now.base,
          head: start.head,
          now: after,
        })
      : earlier.tree;

    const before = yield* takeSame(scratch, { ...earlier, tree: moved }, written);

    const diff = Effect.fnUntraced(function* (args: readonly string[]) {
      const { code, bytes } = yield* execute(scratch, [...diffOptions, ...args]);

      if (code !== 0) {
        return yield* new ReviewError({ message: 'Git could not compare the versions.' });
      }

      const { entries, patch } = readNames([], bytes) ?? { entries: [], patch: Buffer.of() };

      return { entries, listed: readListed(entries), sections: splitPatch(Buffer.from(patch)) };
    });

    const raw = ['--no-abbrev', '--raw', '-z', '-p'];
    const find = ['--find-renames', ...raw];

    const [edits, quiet, toStart, toNow] = yield* Effect.all(
      [
        diff([...find, before, after, '--']),
        diff([
          ...find,
          '--ignore-all-space',
          '--patience',
          '--diff-filter=MR',
          before,
          after,
          '--',
        ]),
        diff([...find, '--unified=0', now.base, before, '--']),
        diff([...find, '--unified=0', now.base, after, '--']),
      ],
      { concurrency: 'unbounded' },
    );

    const counted: PatchIndex = { files: [], slices: [] };
    const counter = indexPatch([...edits.entries], counted.files, counted.slices, 0);

    counter.push(Buffer.concat(edits.sections));
    counter.finish();

    // A file without lines, such as a picture, is one edit too.
    const count = counted.files.reduce(
      (total, { stops = [] }) => total + Math.max(1, stops.length),
      0,
    );

    const open = (commented: readonly CommentedFile[]) =>
      openSince(
        { whole, scratch, before, after, base: now.base, edits, quiet: quiet.sections },
        commented,
      );

    const changedBefore = new Set(toStart.listed.flatMap(({ path, from }) => [path, from]));

    const edited = new Map(
      counted.files.map(({ path, from, changed }) => [path, { from, changed }]),
    );

    const readCode = Effect.fnUntraced(function* (tree: string, path: string) {
      const { bytes } = yield* execute(scratch, ['cat-file', 'blob', tree + ':' + path]);

      return bytes.includes(0) ? [] : linesOf(bytes.toString('utf8'));
    });

    return {
      edits: count,
      /** The files with edits, by their paths. */
      files: edited,
      open,
      /** Whether the branch had changed a file already when it was loaded earlier. */
      wasChanged: ({ path, from = path }: { readonly path: string; readonly from?: string }) =>
        changedBefore.has(path) || changedBefore.has(from),
      /** Reads the earlier version of a file and the one on screen. */
      readVersions: (path: string) =>
        Effect.all({
          old: readCode(before, edited.get(path)?.from ?? path),
          new: readCode(after, path),
        }),
      /** Where the lines of a file in the base went in the earlier version. */
      mapToStart: mapsOf(toStart),
      /** Where they went in the version that is on screen. */
      mapToNow: mapsOf(toNow),
    };
  },
  Effect.mapError((error) => new ReviewError({ message: error.message })),
);

export type Since = Effect.Success<ReturnType<typeof compareWith>>;

/**
 * Opens a review to compare it with versions that were loaded earlier. All are written as trees in a
 * repository of their own, so that Git can show the difference like any other.
 */
export const openVersion: (
  whole: Whole,
  now: Version,
) => Effect.Effect<
  {
    /** The same for the same code on the same base, also when Git writes the patch in another way. */
    readonly print: string;
    readonly compareSince: (start: Earlier) => Effect.Effect<Since, ReviewError, Services>;
  },
  ReviewError,
  Services
> = Effect.fn('openVersion')(
  function* (whole: Whole, now: Version) {
    const files = yield* FileSystem.FileSystem;
    // Goes away with the files of the review.
    const folder = yield* files.makeTempDirectory({ directory: whole.folder });
    const scratch = yield* makeScratch(whole.gitRoot, folder);
    // Git reads the attributes of the files from this index, because no file is checked out.
    const written = yield* writeTree(scratch, now);

    return {
      print: now.base + ' ' + written.tree,
      compareSince: (start: Earlier) =>
        compareWith({ whole, now, folder, scratch, written }, start),
    };
  },
  Effect.mapError((error) => new ReviewError({ message: error.message })),
);
