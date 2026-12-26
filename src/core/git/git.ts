import { Buffer } from 'node:buffer';
import { resolve } from 'node:path';

import { Effect, Equal, Option, Predicate, FileSystem } from 'effect';
import type { Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readLagottoFile } from '../lagottoFile.ts';
import { ReviewError } from '../review.ts';
import { findFolded, showHiddenCode } from './attributes/hiddenCode.ts';
import { nameOf, putAside, readDefault, settleBase } from './base/base.ts';
import type { AskedBase } from './base/base.ts';
import { listBases } from './base/listBases.ts';
import { readSuggestion } from './base/parent.ts';
import {
  captureDiff,
  captureUntracked,
  OutdatedRead,
  quietOptions,
  wholeOptions,
} from './capture.ts';
import type { Capture } from './capture.ts';
import { compareFiles, fileWatch, pathsOf, versionIds } from './filesNow.ts';
import { orderFiles, patchOf, readGenerated } from './orderFiles.ts';
import type { PatchIndex } from './pages.ts';
import { execute, findPlace, git } from './run.ts';
import { serve } from './serving.ts';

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

/** Tells which branch the reader chose, once it is known which one is checked out. */
export type AskBase = (
  place: Effect.Success<ReturnType<typeof readPlace>>['place'],
) => Effect.Effect<AskedBase | undefined, never, FileSystem.FileSystem>;

const build = Effect.fn('build')(
  function* (directory: string, askBase: AskBase, folder: string) {
    const fs = yield* FileSystem.FileSystem;
    const index: PatchIndex = { files: [], slices: [] };
    const quiet: PatchIndex = { files: [], slices: [] };
    const target = folder + '/snapshot';
    const quietTarget = folder + '/quiet';

    const { root, top } = yield* findPlace(directory, folder);
    const usual = yield* readDefault(root);

    const settle = Effect.gen(function* () {
      const { place, repository } = yield* readPlace(root);
      const chosenBefore = yield* askBase(place);
      const { find: findBase, left } = yield* settleBase(root, usual.ref, chosenBefore);
      const findCommit = Effect.map(findBase, (now) => now?.commit);

      // Before the files are read, so that a change while Git reads is noticed, at worst without a need.
      const watch = yield* fileWatch(
        {
          top,
          findBase: findCommit,
          findFolded: (from, paths) =>
            findFolded({ root, top, base: from }, paths).pipe(
              Effect.provideService(FileSystem.FileSystem, fs),
            ),
          scratch: folder,
        },
        (args, copy) => execute(root, args, undefined, copy),
      );

      const before = yield* Effect.option(watch.read);
      const { place: after } = yield* readPlace(root);
      const isMoved = after.branch !== place.branch;

      return { place, repository, chosenBefore, findBase, left, watch, before, isMoved };
    });

    // The marks and the comments of one branch must never be saved with those of another.
    const settled = yield* Effect.repeat(settle, { until: ({ isMoved }) => !isMoved });
    const { place, repository, chosenBefore, findBase, left, watch, before } = settled;
    const base = yield* findBase;

    if (!base) {
      return yield* new ReviewError({ message: 'No common base found with ' + usual.name + '.' });
    }

    const { commit: ancestor, chosen } = base;
    const leftBase = left ?? base.left;
    const remembered = chosen ?? putAside(chosenBefore);
    const own = nameOf(place.branch);
    const suggested = yield* readSuggestion(root, usual.ref, { own, remembered });
    const baseNote = base.note ?? suggested;
    const branch = yield* git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    const head = yield* git(root, ['rev-parse', 'HEAD']);

    // Not by content alone, because a file that was gone can be back as it was.
    const isOutdated = Effect.map(Effect.option(watch.read), (now) => !Equal.equals(before, now));

    const hasQuiet = yield* Effect.scoped(
      Effect.gen(function* () {
        // A checkout-local temp directory can hold snapshots from several live reviews.
        yield* fs.writeFileString(folder + '/.gitignore', '*\n');
        const output = yield* fs.open(target, { flag: 'w' });
        const whole: Capture = { index, output, offset: 0 };
        const hiding = yield* fs.open(quietTarget, { flag: 'w' });
        // One copy for all, so that a file is listed once, also when it is staged while Git reads.
        const checkout = { root, top, indexFile: yield* watch.copyIndex('load.index') };

        const hidden: Capture = { index: quiet, output: hiding, offset: 0 };
        const hide = captureDiff(checkout, hidden, [...quietOptions, ancestor, '--']);

        // At the same time, so that a file is seldom edited between the two.
        const [, isQuietRead] = yield* Effect.all(
          [
            captureDiff(checkout, whole, [...wholeOptions, ancestor, '--'], 'listed'),
            // Without it, the review is still whole and only hides nothing.
            hide.pipe(
              Effect.as(true),
              Effect.orElseSucceed(() => false),
            ),
          ],
          { concurrency: 'unbounded' },
        );

        yield* captureUntracked(checkout, whole);

        yield* showHiddenCode(
          { root, top, base: ancestor },
          {
            whole,
            quiet: hidden,
            others: Option.match(before, { onNone: () => [], onSome: pathsOf }),
            copyIndex: watch.copyIndex('hidden.index'),
          },
        );

        return isQuietRead;
      }),
    ).pipe(
      Effect.tapError(({ message }) =>
        Effect.when(Effect.fail(new OutdatedRead({ message })), isOutdated),
      ),
    );

    const paths = index.files.map((file) => file.path);
    const { files, slices } = orderFiles(index, yield* readGenerated(root, paths));

    const lagottoFile = yield* readLagottoFile((args) => execute(root, args), {
      ref: usual.ref,
      base: usual.name,
      paths,
    });

    const hiding = { target: quietTarget, index: hasQuiet ? quiet : undefined };

    const served = yield* serve({
      root,
      top,
      base: ancestor,
      folder,
      files,
      slices,
      target,
      quiet: hiding,
    });

    /** What the diff would show differently now, or nothing while a rebase is under way. */
    const findChanges = Effect.gen(function* () {
      const now = yield* watch.read;

      if (now.isRebasing || Option.isNone(before)) {
        return undefined;
      }

      const isUnknown = !now.hasBase && now.branch === before.value.branch;

      return isUnknown ? undefined : compareFiles(before.value, now, files);
    });

    const versionOf = Option.getOrUndefined(Option.map(before, versionIds));

    const versioned = Array.from(files, (file) => {
      const version = versionOf?.(file);

      return { ...file, ...(version === undefined ? {} : { version }) };
    });

    return {
      branch: branch.trim(),
      base: chosen?.name ?? usual.name,
      ...(chosen ? { defaultBase: usual.name } : {}),
      ...(leftBase ? { leftBase } : {}),
      ...(baseNote ? { baseNote } : {}),
      /** The branch to compare with the next time, or to offer again. */
      remembered,
      ...(lagottoFile === undefined ? {} : { lagottoFile }),
      /** The checkout, which the paths of the files start from. */
      root: top,
      /** The folder to run Git in. */
      gitRoot: root,
      /** Where the review keeps its files for as long as it is open. */
      folder,
      place,
      repository,
      files: versioned,
      /** The commit that the changes start from. */
      mergeBase: ancestor,
      /** The commit that was checked out. */
      head: head.trim(),
      /** All changes, as they were when the review opened. */
      readWhole: Effect.map(fs.readFile(target), (bytes) =>
        patchOf(Buffer.from(bytes), files, slices),
      ).pipe(Effect.mapError((error) => new ReviewError({ message: error.message }))),
      ...served,
      findChanges,
      findBases: Effect.flatMap(watch.copyIndex('bases.index'), (indexFile) =>
        listBases({ root, top, indexFile }, usual, { asked: remembered, own }),
      ),
    };
  },
  // Git stops when a file goes that it already listed. The branch can be another one by then, so
  // nothing of the failed read counts.
  Effect.retry({ times: 2, while: Predicate.isTagged('OutdatedRead') }),
);

export const readReview = (
  directory: string,
  askBase: AskBase = () => Effect.undefined,
): Effect.Effect<
  Effect.Success<ReturnType<typeof build>>,
  ReviewError,
  Scope.Scope | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.makeTempDirectoryScoped()),
    Effect.flatMap((folder) => build(directory, askBase, folder)),
    Effect.mapError((error) => new ReviewError({ message: error.message })),
  );
