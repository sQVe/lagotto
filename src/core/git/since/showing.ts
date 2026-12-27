import { Buffer } from 'node:buffer';
import { hash } from 'node:crypto';

import { Effect, FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import type { FoundChanges } from '../../review.ts';
import { capturePatch } from '../capture.ts';
import { orderFiles, readGenerated } from '../orderFiles.ts';
import type { PatchIndex } from '../pages/pages.ts';
import { execute, git } from '../run.ts';
import { serve } from '../serving.ts';
import { addCommented, versionNames, writeUnchanged } from './commented.ts';
import type { CommentedFile } from './commented.ts';
import { splitHunks } from './sections.ts';

/** The review that is compared with an earlier version of itself. */
export interface Whole {
  /** The folder to run Git in. */
  readonly gitRoot: string;
  /** Where it keeps its files for as long as it is open. */
  readonly folder: string;
  readonly files: readonly { readonly path: string }[];
  readonly findChanges: Effect.Effect<
    FoundChanges | undefined,
    ReviewError,
    ChildProcessSpawner.ChildProcessSpawner
  >;
}

/** What Git lists about a file. */
export interface Listed {
  readonly path: string;
  readonly from: string;
  readonly status: string;
  /** The mode of its new version. */
  readonly mode: string;
  /** The ids of its old and its new version. */
  readonly old: string;
  readonly object: string;
}

export interface Diff {
  /** The same as `listed`, the way Git writes it. */
  readonly entries: readonly string[];
  readonly listed: readonly Listed[];
  readonly sections: readonly Buffer[];
}

interface Compared {
  readonly whole: Whole;
  /** The repository with both versions. */
  readonly scratch: string;
  readonly before: string;
  readonly after: string;
  /** The version that the whole review starts from. */
  readonly base: string;
  readonly edits: Diff;
  /** The diffs of the files that differ in more than whitespace. */
  readonly quiet: readonly Buffer[];
}

/** A changed file type has the diff of a deleted file and of a new one. */
export const sectionsOf = ({ status }: Pick<Listed, 'status'>): number => (status === 'T' ? 2 : 1);

/** What happened to a file of which both versions are regular files. */
const bothVersions = new Set(['M', 'R']);

/** Names both versions of a file, which Git leaves out when only its name or its mode changed. */
const withNames = (part: Buffer, { from, path, object, mode }: Listed) => {
  const { head, hunks } = splitHunks(part);

  return hunks.length > 0 || head.includes('\n+++ ')
    ? part
    : Buffer.concat([part, versionNames({ from, path }, { object, mode })]);
};

const readObject = Effect.fn('readObject')(function* (scratch: string, object: string) {
  const { code, bytes } = yield* execute(scratch, ['cat-file', 'blob', object]);

  if (code !== 0) {
    return yield* new ReviewError({ message: 'Git could not read a file with comments.' });
  }

  return bytes;
});

/** Puts the lines of comments in the diffs of their files. */
const addToEdited = Effect.fn('addToEdited')(function* (
  scratch: string,
  { listed, sections }: Diff,
  commented: readonly CommentedFile[],
) {
  const byPath = new Map(commented.map((file) => [file.path, file]));
  const parts: Buffer[] = [];
  let next = 0;

  for (const file of listed) {
    const own = sections.slice(next, next + sectionsOf(file));
    const comments = byPath.get(file.path);
    const [only] = own;

    next += own.length;

    // Any other file shows all of its lines already.
    if (only && comments && bothVersions.has(file.status)) {
      const content = yield* readObject(scratch, file.object);
      const isText = content.length > 0 && !content.includes(0);

      const lines = { ...comments, content };
      const part = isText ? addCommented(withNames(only, file), lines) : only;

      parts.push(part);
    } else {
      parts.push(...own);
    }
  }

  return parts;
});

const headerOf = (part: Buffer) => part.toString('latin1', 0, part.indexOf('\n'));

const writeEntry = ({ mode, object, status, from, path }: Listed) => {
  const names = path === from ? [path] : [from, path];

  return [[':' + mode, mode, object, object, status].join(' '), ...names];
};

/** The diff without whitespace changes. A file that has no others is there for its comments only. */
const findQuiet = (
  { listed, sections }: Diff,
  quiet: readonly Buffer[],
  commented: readonly CommentedFile[],
): Diff => {
  const known = new Map(quiet.map((part) => [headerOf(part), part]));
  const paths = new Set(commented.map(({ path }) => path));
  const files: Listed[] = [];
  const parts: Buffer[] = [];
  let next = 0;

  for (const file of listed) {
    const part = sections[next];

    next += sectionsOf(file);

    if (!part || !bothVersions.has(file.status)) {
      continue;
    }

    const alone = paths.has(file.path) ? Buffer.from(splitHunks(part).head, 'latin1') : undefined;
    const own = known.get(headerOf(part)) ?? alone;

    if (own) {
      files.push(file);
      parts.push(own);
    }
  }

  return { entries: files.flatMap(writeEntry), listed: files, sections: parts };
};

const fileOrLink = /^(1[02]0\d{3}) blob ([\da-f]+)\t/u;

/** Writes the diffs of files that have comments and no edits. */
const writeUnedited = Effect.fn('writeUnedited')(function* (
  { scratch, after, base }: Pick<Compared, 'scratch' | 'after' | 'base'>,
  commented: readonly CommentedFile[],
) {
  const entries: string[] = [];
  const parts: Buffer[] = [];

  for (const file of commented) {
    const tree = file.deleted ? base : after;
    const args = ['--literal-pathspecs', 'ls-tree', '-z', tree, '--', file.path];
    const output = yield* git(scratch, args, 'Git could not find a file with comments.');
    const [, mode, object] = fileOrLink.exec(output) ?? [];

    if (mode === undefined || object === undefined) {
      continue;
    }

    const content = yield* readObject(scratch, object);

    entries.push([':' + mode, mode, object, object, 'M'].join(' '), file.path);
    parts.push(writeUnchanged({ ...file, content }, { object, mode }));
  }

  return { entries, parts };
});

/** Tells the diff of each file from an earlier one, also by the lines that only a comment adds. */
const versionIds = ({ listed }: Diff, commented: readonly CommentedFile[]) => {
  const edited = new Map(listed.map((file) => [file.path, file]));
  const lines = new Map(commented.map((file) => [file.path, file.lines]));

  return (path: string, unedited: string | undefined) => {
    const parts = [edited.get(path) ?? unedited, lines.get(path)];

    return hash('sha1', JSON.stringify(parts), 'base64url');
  };
};

/** Shows what changed since an earlier version, and the lines that comments are about. */
export const openSince = Effect.fn('openSince')(
  function* (
    { whole, scratch, before, after, base, edits, quiet }: Compared,
    commented: readonly CommentedFile[],
  ) {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const marks = new Map(commented.map(({ path, lines }) => [path, new Map(lines)]));

    const write = Effect.fnUntraced(function* (
      target: string,
      { entries, parts }: Effect.Success<ReturnType<typeof writeUnedited>>,
    ) {
      const index: PatchIndex = { files: [], slices: [] };
      const output = yield* files.open(target, { flag: 'w' });

      yield* capturePatch(
        { index, output, offset: 0, commented: marks },
        entries,
        Buffer.concat(parts),
      );

      return index;
    }, Effect.scoped);

    const edited = new Set(edits.listed.map(({ path }) => path));
    const others = commented.filter(({ path }) => !edited.has(path));
    const unedited = yield* writeUnedited({ scratch, after, base }, others);
    const deleted = new Set(others.flatMap((file) => (file.deleted ? [file.path] : [])));
    const target = folder + '/snapshot';
    const quietTarget = folder + '/quiet';

    const all = yield* write(target, {
      entries: [...edits.entries, ...unedited.entries],
      parts: [...(yield* addToEdited(scratch, edits, commented)), ...unedited.parts],
    });

    const other = findQuiet(edits, quiet, commented);

    const hidden = yield* write(quietTarget, {
      entries: [...other.entries],
      parts: yield* addToEdited(scratch, other, commented),
    });

    for (const file of all.files) {
      if (deleted.has(file.path)) {
        file.status = 'D';
      }

      // A saved patch has only a stand-in for the content of a picture.
      delete file.picture;
      delete file.image;

      // Without edits, a document is there for a comment, and has nothing to compare when rendered.
      if (file.additions + file.deletions === 0) {
        delete file.markdown;
      }
    }

    const paths = all.files.map(({ path }) => path);
    const { files: shown, slices } = orderFiles(all, yield* readGenerated(scratch, paths));

    const served = yield* serve({
      root: scratch,
      top: scratch,
      base: before,
      folder,
      files: shown,
      slices,
      target,
      quiet: { target: quietTarget, index: hidden },
    });

    const indices = new Map(shown.map(({ path }, index) => [path, index]));

    /** Says what the whole review finds about the files that are shown. */
    const findChanges = Effect.map(whole.findChanges, (found) => {
      if (!found) {
        return undefined;
      }

      const here = found.files.flatMap(({ index, differs }) => {
        const place = indices.get(whole.files[index]?.path ?? '');

        return place === undefined ? [] : [{ index: place, differs }];
      });

      return { ...found, files: here, added: found.added + found.files.length - here.length };
    });

    const versionOf = versionIds(edits, commented);

    const versioned = Array.from(shown, (file) => ({
      ...file,
      version: versionOf(file.path, file.old),
    }));

    return { ...served, files: versioned, findChanges };
  },
  Effect.mapError((error) => new ReviewError({ message: error.message })),
);
