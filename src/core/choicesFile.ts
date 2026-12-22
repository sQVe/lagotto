import { Clock, Effect, FileSystem, Option, Predicate, Schedule, Semaphore } from 'effect';
import type { PlatformError } from 'effect';

import { defaultChoices, formatChoices, parseChoices } from './choices.ts';
import type { ChoiceChanges, Choices } from './choices.ts';
import { ReviewError } from './review.ts';

interface ReadChoices {
  readonly choices: typeof Choices.Type;
  readonly problem?: string;
}

const pathIn = (folder: string) => folder + '/choices.json';

const isMissing = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'NotFound');

const isTaken = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'AlreadyExists');

const lostLock = (error: PlatformError.PlatformError | ReviewError) =>
  Predicate.isTagged(error, 'PlatformError') && isMissing(error);

const read = Effect.fn('read')(function* (path: string) {
  const files = yield* FileSystem.FileSystem;

  return yield* files.readFileString(path).pipe(
    Effect.map(parseChoices),
    Effect.catchIf(isMissing, () => Effect.succeed({ state: 'saved' as const, saved: {} })),
    Effect.orElseSucceed(() => ({ state: 'unreadable' as const })),
  );
});

const describe = (state: 'damaged' | 'retired' | 'newer' | 'unreadable', path: string) => {
  const replaced = ' Lagotto uses the defaults, and your next choice replaces the file.';

  const problems = {
    damaged: 'Your saved choices in ' + path + ' are damaged.' + replaced,
    retired: 'Your saved choices in ' + path + ' are from an older Lagotto.' + replaced,
    newer:
      'Your saved choices in ' +
      path +
      ' are from a newer Lagotto. Update Lagotto to use them. Until then it uses the defaults and saves no choices.',
    unreadable:
      'Lagotto cannot open your saved choices in ' +
      path +
      '. Check that you may read the file. Until then it uses the defaults and saves no choices.',
  };

  return problems[state];
};

const readChoices = Effect.fn('readChoices')(function* (path: string) {
  const found = yield* read(path);

  const result: ReadChoices =
    found.state === 'saved'
      ? { choices: { ...defaultChoices, ...found.saved } }
      : { choices: defaultChoices, problem: describe(found.state, path) };

  return result;
});

const abandonedAfter = 5000;

// A window holds the lock for a few milliseconds, so an old one is from a crash or a stalled save.
const removeAbandoned = Effect.fn('removeAbandoned')(
  function* (lock: string) {
    const files = yield* FileSystem.FileSystem;
    const { mtime } = yield* files.stat(lock);
    const now = yield* Clock.currentTimeMillis;
    const age = Option.map(mtime, (created) => Math.abs(now - created.getTime()));

    if (Option.isSome(age) && age.value > abandonedAfter) {
      yield* files.remove(lock, { recursive: true });
    }
  },
  (effect) => Effect.ignore(effect),
);

const takeLock = Effect.fn('takeLock')(function* (lock: string) {
  const files = yield* FileSystem.FileSystem;

  return yield* files.makeDirectory(lock).pipe(
    Effect.tapError((error) => (isTaken(error) ? removeAbandoned(lock) : Effect.void)),
    Effect.retry({ while: isTaken, times: 400, schedule: Schedule.spaced('20 millis') }),
  );
});

/** Adds the changes to what is saved now, which another window may have changed. */
const saveChoices = Effect.fn('saveChoices')(function* (
  folder: string,
  changes: typeof ChoiceChanges.Type,
) {
  const files = yield* FileSystem.FileSystem;
  const path = pathIn(folder);
  const lock = path + '.lock';

  const merge = Effect.gen(function* () {
    // Goes away with the lock, so a save that lost its lock cannot replace the file.
    const next = yield* files.makeTempFile({ directory: lock });
    const found = yield* read(path);

    if (found.state === 'newer' || found.state === 'unreadable') {
      return yield* new ReviewError({ message: describe(found.state, path) });
    }

    const saved = found.state === 'saved' ? found.saved : {};

    yield* files.writeFileString(next, formatChoices({ ...saved, ...changes }));

    // A crash while writing must not damage the saved file, so replace it in one step.
    return yield* files.rename(next, path);
  });

  const save = Effect.acquireUseRelease(
    takeLock(lock),
    () => merge,
    () => Effect.ignore(files.remove(lock, { recursive: true })),
  );

  return yield* files.makeDirectory(folder, { recursive: true }).pipe(
    Effect.andThen(save.pipe(Effect.retry({ while: lostLock, times: 3 }))),
    Effect.catchTag('PlatformError', () =>
      Effect.fail(
        new ReviewError({
          message:
            'Lagotto could not save your choice in ' +
            path +
            '. Check that you may change the folder and that the disk has room.',
        }),
      ),
    ),
  );
});

/** The choices saved in a folder. Each host makes one, and the file's lock covers the others. */
export const savedChoices = (
  folder: string,
): {
  read: Effect.Effect<ReadChoices, never, FileSystem.FileSystem>;
  save: (
    changes: typeof ChoiceChanges.Type,
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
} => {
  const path = pathIn(folder);
  // Saves in the order the reader chose, and lets a reload see the choice made just before it.
  const turn = Semaphore.makeUnsafe(1);

  const slow = {
    choices: defaultChoices,
    problem: 'Reading ' + path + ' takes too long. Lagotto uses the defaults. Reload to try again.',
  };

  return {
    read: turn
      .withPermit(readChoices(path))
      .pipe(Effect.timeoutOrElse({ duration: '5 seconds', orElse: () => Effect.succeed(slow) })),
    // Reloading the page right after a choice must not stop the save.
    save: (changes) => Effect.uninterruptible(turn.withPermit(saveChoices(folder, changes))),
  };
};
