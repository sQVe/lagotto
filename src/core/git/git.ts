import { Buffer } from 'node:buffer';

import { Effect, Equal, Option, Predicate, FileSystem } from 'effect';
import type { Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { readLagottoFile } from '../lagottoFile.ts';
import { ReviewError } from '../review.ts';
import { findFolded, namesOf, showHiddenCode } from './attributes/hiddenCode.ts';
import { failWithoutBase, nameOf, putAside, readDefault, settleBase } from './base/base.ts';
import type { AskedBase } from './base/base.ts';
import { listBases } from './base/listBases.ts';
import { readSuggestion } from './base/parent.ts';
import {
  captureDiff,
  captureFile,
  listUntracked,
  OutdatedRead,
  quietOptions,
  wholeOptions,
} from './capture.ts';
import type { Capture } from './capture.ts';
import { compareFiles, fileWatch, pathsOf, versionIds } from './filesNow.ts';
import { orderFiles, patchOf, readGenerated } from './orderFiles.ts';
import type { PatchIndex } from './pages/pages.ts';
import { execute, findPlace } from './run.ts';
import type { Place } from './run.ts';
import { serve } from './serving.ts';
import { readBranch, readPlace, readRepository } from './worktrees/place.ts';

/** Tells which branch the reader chose, once it is known which one is checked out. */
export type AskBase = (
  place: Effect.Success<ReturnType<typeof readPlace>>['place'],
  repository: string,
) => Effect.Effect<AskedBase | undefined, never, FileSystem.FileSystem>;

/** Tells which branch the reader wants as the default one of a repository. */
export type FindDefault = (
  repository: string,
) => Effect.Effect<string | undefined, never, FileSystem.FileSystem>;

interface Asks {
  readonly askBase: AskBase;
  readonly findDefault: FindDefault;
}

/** Runs what does not wait for each other, because starting Git takes longer than most of its work. */
const atOnce = <const Steps extends readonly Effect.Effect<unknown, unknown, unknown>[]>(
  steps: Steps,
) => Effect.all(steps, { concurrency: 'unbounded' });

/** Settles which branch the review is of, what it compares with and which files differ, all as one. */
const settleReview = Effect.fn('settleReview')(function* (
  { root, top }: Place,
  { askBase, findDefault }: Asks,
  folder: string,
) {
  const fs = yield* FileSystem.FileSystem;

  const watching = fileWatch(
    {
      top,
      findFolded: (from, paths) =>
        findFolded({ root, top, base: from }, paths).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
        ),
      scratch: folder,
    },
    (args, copy) => execute(root, args, undefined, copy),
  );

  // The same for every branch, so it is read once.
  const findUsual = readRepository(root).pipe(
    Effect.flatMap(findDefault),
    Effect.flatMap((named) => readDefault(root, [], named)),
  );

  const lasting = yield* Effect.cached(atOnce([findUsual, watching]));

  const settle = Effect.gen(function* () {
    const [{ place, repository }, [usual, watch]] = yield* atOnce([readPlace(root), lasting]);
    const chosenBefore = yield* askBase(place, repository);
    const { find, readLast, left } = yield* settleBase(root, usual.ref, chosenBefore);
    const findCommit = Effect.map(find, (now) => now?.commit);
    const look = watch.read(findCommit);

    // Before the files are read, so that a change while Git reads is noticed, at worst without a need.
    const [before, names] = yield* atOnce([
      Effect.option(look),
      // The commit, and then the full name of the branch. Git makes a short name longer when a tag
      // has it too.
      execute(root, ['rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']),
    ]);

    const base = readLast() ?? (yield* find);
    // Last, so that all of the above is about the same branch.
    const isMoved = (yield* readBranch(root)) !== place.branch;
    const asked = { usual, chosenBefore, base, left };
    const files = { look, copyIndex: watch.copyIndex, before };

    return { place, repository, names, asked, files, isMoved };
  });

  // The marks and the comments of one branch must never be saved with those of another.
  const { place, repository, names, asked, files } = yield* Effect.repeat(settle, {
    until: ({ isMoved }) => !isMoved,
  });

  // Without a commit yet, there is no base either, and that says more.
  if (asked.base && names.code !== 0) {
    return yield* new ReviewError({ message: 'Git could not read the branch.' });
  }

  const [head = '', ref = ''] = names.output.split('\n');

  return { place, repository, head, branch: nameOf(ref), ...asked, ...files };
});

const build = Effect.fn('build')(
  function* (directory: string, asks: Asks, folder: string) {
    const fs = yield* FileSystem.FileSystem;
    const index: PatchIndex = { files: [], slices: [] };
    const quiet: PatchIndex = { files: [], slices: [] };
    const target = folder + '/snapshot';
    const quietTarget = folder + '/quiet';

    const { root, top } = yield* findPlace(directory, folder);

    const settled = yield* settleReview({ root, top }, asks, folder);
    const { place, repository, head, branch, usual, chosenBefore, base, left } = settled;
    const { look, copyIndex, before } = settled;

    if (!base) {
      return yield* failWithoutBase(root, usual);
    }

    const { commit: ancestor, chosen } = base;
    const leftBase = left ?? base.left;
    const remembered = chosen ?? putAside(chosenBefore);
    const own = nameOf(place.branch);

    // Not by content alone, because a file that was gone can be back as it was.
    const isOutdated = Effect.map(Effect.option(look), (now) => !Equal.equals(before, now));

    const capture = Effect.scoped(
      Effect.gen(function* () {
        // A checkout-local temp directory can hold snapshots from several live reviews.
        yield* fs.writeFileString(folder + '/.gitignore', '*\n');
        const output = yield* fs.open(target, { flag: 'w' });
        const whole: Capture = { index, output, offset: 0 };
        const hiding = yield* fs.open(quietTarget, { flag: 'w' });
        // One copy for all, so that a file is listed once, also when it is staged while Git reads.
        const checkout = { root, top, indexFile: yield* copyIndex('load.index') };

        const hidden: Capture = { index: quiet, output: hiding, offset: 0 };
        const hide = captureDiff(checkout, hidden, [...quietOptions, ancestor, '--']);

        // At the same time, so that a file is seldom edited between the two.
        const [, isQuietRead, untracked] = yield* atOnce([
          captureDiff(checkout, whole, [...wholeOptions, ancestor, '--'], 'listed'),
          // Without it, the review is still whole and only hides nothing.
          hide.pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          ),
          listUntracked(checkout),
        ]);

        // One at a time, in the order in which the review lists them.
        for (const path of untracked) {
          yield* captureFile(checkout, whole, path);
        }

        const others = Option.match(before, { onNone: () => [], onSome: pathsOf });
        // Looking for hidden code can add files, but only among these.
        const possible = new Set([...index.files.flatMap(namesOf), ...others]);

        const show = showHiddenCode(
          { root, top, base: ancestor },
          {
            whole,
            quiet: hidden,
            others,
            copyIndex: copyIndex('hidden.index'),
          },
        );

        const [, marked] = yield* atOnce([show, readGenerated(root, Array.from(possible))]);

        return { isQuietRead, marked, checkout };
      }),
    ).pipe(
      Effect.tapError(({ message }) =>
        Effect.when(Effect.fail(new OutdatedRead({ message })), isOutdated),
      ),
    );

    const [{ isQuietRead, marked, checkout }, suggested, limitTo] = yield* atOnce([
      capture,
      readSuggestion(root, usual.ref, { own, remembered }),
      readLagottoFile((args) => execute(root, args), { ref: usual.ref, base: usual.name }),
    ]);

    const baseNote = base.note ?? suggested;
    const { files, slices } = orderFiles(index, marked);
    const lagottoFile = limitTo(index.files.map((file) => file.path));
    const hiding = { target: quietTarget, index: isQuietRead ? quiet : undefined };

    const served = yield* serve({
      ...checkout,
      base: ancestor,
      folder,
      files,
      slices,
      target,
      quiet: hiding,
    });

    /** What the diff would show differently now, or nothing while a rebase is under way. */
    const findChanges = Effect.gen(function* () {
      const now = yield* look;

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
      branch,
      base: chosen?.name ?? usual.name,
      ...(chosen ? { defaultBase: usual.name } : {}),
      ...(leftBase ? { leftBase } : {}),
      ...(baseNote ? { baseNote } : {}),
      ...usual.notes,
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
      head,
      /** All changes, as they were when the review opened. */
      readWhole: Effect.map(fs.readFile(target), (bytes) =>
        patchOf(Buffer.from(bytes), files, slices),
      ).pipe(Effect.mapError((error) => new ReviewError({ message: error.message }))),
      ...served,
      findChanges,
      findBases: Effect.flatMap(copyIndex('bases.index'), (indexFile) =>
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
  findDefault: FindDefault = () => Effect.undefined,
): Effect.Effect<
  Effect.Success<ReturnType<typeof build>>,
  ReviewError,
  Scope.Scope | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.makeTempDirectoryScoped()),
    Effect.flatMap((folder) => build(directory, { askBase, findDefault }, folder)),
    Effect.mapError((error) => new ReviewError({ message: error.message })),
  );
