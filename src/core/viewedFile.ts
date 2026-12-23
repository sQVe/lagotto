import { hash } from 'node:crypto';

import { Clock, Duration, Effect, FileSystem, Option, Semaphore } from 'effect';

import type { ChangedLines } from './changedLines.ts';
import type { ReviewError } from './review.ts';
import { changeSaved, pathOf, readSaved } from './savedFile.ts';
import type { SavedFile } from './savedFile.ts';
import { markViewed, viewedFormat } from './viewed.ts';
import type { ViewedFiles } from './viewed.ts';

/** What a review belongs to. Worktrees of a repository share it when they are on the same branch. */
export interface Place {
  /** The Git folder. */
  readonly repository: string;
  /** The full name of the branch, or nothing without one. */
  readonly branch: string;
}

interface Opened {
  readonly saved: ViewedFiles;
  readonly problem?: string;
}

const keptDays = 90;
const keptFor = Duration.days(keptDays);
const ownName = /^[\da-f]{64}\.json$/u;

/** The files marked as viewed, saved for each repository and branch. Each host makes one. */
export const savedViewed = (
  dataFolder: string,
): {
  open: (place: Place) => Effect.Effect<Opened, never, FileSystem.FileSystem>;
  save: (
    place: Place,
    marks: ReadonlyMap<string, ChangedLines | undefined>,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
  /** Forgets the branches that nobody opened for 90 days. */
  forgetOld: Effect.Effect<void, never, FileSystem.FileSystem>;
} => {
  const folder = dataFolder + '/viewed';
  const turn = Semaphore.makeUnsafe(1);

  const fileOf = ({ repository, branch }: Place): SavedFile<ViewedFiles> => ({
    folder,
    name: hash('sha256', JSON.stringify([repository, branch]), 'hex') + '.json',
    format: viewedFormat,
    empty: { files: [] },
    turn,
    words: {
      all: 'viewed files',
      one: 'mark',
      many: 'marks',
      instead: 'shows none as viewed',
    },
  });

  const open = Effect.fn('open')(function* (place: Place) {
    const files = yield* FileSystem.FileSystem;
    const file = fileOf(place);
    const now = new Date(yield* Clock.currentTimeMillis);

    // The time of the file says when its branch was last opened.
    yield* Effect.ignore(files.utimes(pathOf(file), now, now)).pipe(
      Effect.timeoutOption('5 seconds'),
    );

    return yield* readSaved(file);
  });

  const forgetOld = Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const now = yield* Clock.currentTimeMillis;
    const names = yield* files.readDirectory(folder);

    const forget = Effect.fnUntraced(function* (path: string) {
      const { mtime } = yield* files.stat(path);
      const opened = Option.getOrUndefined(mtime)?.getTime() ?? now;

      if (now - opened > Duration.toMillis(keptFor)) {
        yield* files.remove(path);
      }
    });

    for (const name of names.filter((entry) => ownName.test(entry))) {
      yield* Effect.ignore(forget(folder + '/' + name));
    }
  }).pipe(Effect.ignore);

  return {
    open,
    save: (place, marks) => changeSaved(fileOf(place), (saved) => markViewed(saved, marks)),
    forgetOld,
  };
};
