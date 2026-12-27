import { Clock, Duration, Effect, FileSystem, Semaphore } from 'effect';

import type { ReviewError } from '../review.ts';
import { branchFile } from '../savedFile/branchFile.ts';
import type { Place } from '../savedFile/branchFile.ts';
import { changeSaved, forgetSaved, isOlder, pathOf, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import type { PlacedFile, RenamedFile } from './queue.ts';
import { chooseBase, followRenames, markViewed, placeViewed, viewedFormat } from './viewed.ts';
import type { ChosenBase, NewMark, ViewedFiles } from './viewed.ts';

interface Changes {
  readonly marks: readonly NewMark[];
  readonly places: readonly PlacedFile[];
  /** Those of these files that have another name now. */
  readonly renamed: readonly RenamedFile[];
}

interface Opened {
  readonly saved: ViewedFiles;
  readonly problem?: string;
}

const keptDays = 90;
const keptFor = Duration.days(keptDays);
/** A day later, so nobody can be opening a branch that still counts while its file is emptied. */
const emptiedAfter = Duration.days(keptDays + 1);
const ownName = /^[\da-f]{64}\.json$/u;

/** The files marked as viewed, saved for each repository and branch. Each host makes one. */
export const savedViewed = (
  dataFolder: string,
): {
  open: (place: Place) => Effect.Effect<Opened, never, FileSystem.FileSystem>;
  /** Reads them without counting as a visit. */
  read: (place: Place) => Effect.Effect<ViewedFiles, never, FileSystem.FileSystem>;
  save: (
    place: Place,
    changes: Changes,
    opened: number,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
  saveBase: (
    place: Place,
    base: ChosenBase | undefined,
    /** Whether it may replace the one that is saved now, which another window can have chosen. */
    replaces: (now: ChosenBase | undefined) => boolean,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
  forgetOld: Effect.Effect<void, never, FileSystem.FileSystem>;
} => {
  const folder = dataFolder + '/viewed';
  const turn = Semaphore.makeUnsafe(1);

  const fileNamed = (name: string): SavedFile<ViewedFiles> => ({
    folder,
    name,
    format: viewedFormat,
    empty: { files: [] },
    turn,
    keptFor,
    words: {
      all: 'viewed files',
      one: 'mark',
      many: 'marks',
      instead: 'shows none as viewed',
    },
  });

  const fileOf = (place: Place) => fileNamed(branchFile(place));

  const open = Effect.fn('open')(function* (place: Place) {
    const files = yield* FileSystem.FileSystem;
    const file = fileOf(place);
    const now = new Date(yield* Clock.currentTimeMillis);

    // The time of the file says when its branch was last opened.
    const touch = isOlder(file, keptFor).pipe(
      Effect.flatMap((old) => (old ? Effect.void : files.utimes(pathOf(file), now, now))),
      Effect.ignore,
    );

    yield* Effect.timeoutOption(touch, '5 seconds');

    return yield* readSaved(file);
  });

  const forgetOld = Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const names = yield* files.readDirectory(folder);

    for (const name of names.filter((entry) => ownName.test(entry))) {
      yield* forgetSaved(fileNamed(name), emptiedAfter);
    }
  }).pipe(Effect.ignore);

  return {
    open,
    read: (place) => Effect.map(readSaved(fileOf(place)), ({ saved }) => saved),
    save: Effect.fn('save')(function* (place, { marks, places, renamed }, opened) {
      const now = yield* Clock.currentTimeMillis;

      yield* changeSaved(fileOf(place), (saved) =>
        placeViewed(
          markViewed(followRenames(saved, renamed, { opened, now }), marks, { opened, now }),
          places,
        ),
      );
    }),
    saveBase: (place, base, replaces) =>
      changeSaved(fileOf(place), (saved) =>
        replaces(saved.base) ? chooseBase(saved, base) : saved,
      ),
    forgetOld,
  };
};
