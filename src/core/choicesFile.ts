import { Clock, Effect, FileSystem, Option, Predicate, Schedule } from 'effect';
import type { PlatformError } from 'effect';

import { defaultChoices, formatChoices, parseChoices } from './choices.ts';
import type { ChoiceChanges, Choices } from './choices.ts';
import { ReviewError } from './review.ts';

const pathIn = (folder: string) => folder + '/choices.json';

const isMissing = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'NotFound');

const isTaken = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'AlreadyExists');

const read = Effect.fn('read')(function* (path: string) {
  const files = yield* FileSystem.FileSystem;

  return yield* files.readFileString(path).pipe(
    Effect.map(parseChoices),
    Effect.catchIf(isMissing, () => Effect.succeed({ state: 'missing' as const })),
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

export const readChoices = Effect.fn('readChoices')(function* (
  folder: string,
): Effect.fn.Return<
  { choices: typeof Choices.Type; problem?: string },
  never,
  FileSystem.FileSystem
> {
  const path = pathIn(folder);
  const found = yield* read(path);

  if (found.state === 'saved') {
    return { choices: { ...defaultChoices, ...found.saved } };
  }

  return found.state === 'missing'
    ? { choices: defaultChoices }
    : { choices: defaultChoices, problem: describe(found.state, path) };
});

const abandonedAfter = 5000;

// A window holds the lock for a few milliseconds, so an old one was left by a crash.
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
export const saveChoices = Effect.fn('saveChoices')(function* (
  folder: string,
  changes: typeof ChoiceChanges.Type,
): Effect.fn.Return<void, ReviewError, FileSystem.FileSystem> {
  const files = yield* FileSystem.FileSystem;
  const path = pathIn(folder);
  const lock = path + '.lock';

  const merge = Effect.gen(function* () {
    const found = yield* read(path);

    if (found.state === 'newer' || found.state === 'unreadable') {
      return yield* new ReviewError({ message: describe(found.state, path) });
    }

    const saved = found.state === 'saved' ? found.saved : {};

    // A crash while writing must not damage the saved file, so replace it in one step.
    yield* files.writeFileString(path + '.new', formatChoices({ ...saved, ...changes }));

    return yield* files.rename(path + '.new', path);
  });

  return yield* files.makeDirectory(folder, { recursive: true }).pipe(
    Effect.andThen(
      Effect.acquireUseRelease(
        takeLock(lock),
        () => merge,
        () => Effect.ignore(files.remove(lock, { recursive: true })),
      ),
    ),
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
