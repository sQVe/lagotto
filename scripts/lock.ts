import { Effect, FileSystem, Option, Predicate, Schema } from 'effect';
import type { PlatformError, Scope } from 'effect';

import { RunError } from './runError.ts';

/** Where a runner keeps what belongs to one run, and the state of its window. */
export const runFolder = '.lagotto-dev';

// `process.kill` reads 0 and negative pids as process groups.
const Pid = Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)));
const Record = Schema.fromJsonString(Schema.Struct({ pid: Pid }));
const decodeRecord = Schema.decodeOption(Record);

const owner = (text: string) => {
  const record = decodeRecord(text);

  return Option.map(record, (decoded) => decoded.pid);
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return Predicate.hasProperty(error, 'code') && error.code === 'EPERM';
  }
};

const missing = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'NotFound');

const exists = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'AlreadyExists');

/** Whether a runner that still runs holds a lock. */
export const isHeld = Effect.fn('isHeld')(function* (
  lock: string,
): Effect.fn.Return<boolean, never, FileSystem.FileSystem> {
  const files = yield* FileSystem.FileSystem;
  const text = yield* Effect.orElseSucceed(files.readFileString(lock), () => '');

  return Option.exists(owner(text), alive);
});

const takeOver = Effect.fn('takeOver')(function* (
  lock: string,
  create: Effect.Effect<void, PlatformError.PlatformError>,
) {
  const files = yield* FileSystem.FileSystem;

  const text = yield* files
    .readFileString(lock)
    .pipe(Effect.catchIf(missing, () => Effect.succeed('')));

  const pid = owner(text);

  if (Option.isSome(pid) && alive(pid.value)) {
    return yield* new RunError({
      message:
        'Another runner (pid ' +
        String(pid.value) +
        ') holds ' +
        lock +
        '. Stop it, or delete the file if no runner is active.',
    });
  }

  yield* files.remove(lock, { force: true });

  return yield* create.pipe(
    Effect.catchIf(exists, () =>
      Effect.fail(new RunError({ message: 'Another runner took ' + lock + '.' })),
    ),
  );
});

// Linking a complete file claims the lock atomically, so no runner reads a half-written lock.
export const claim = Effect.fn('claim')(function* (
  lock: string,
): Effect.fn.Return<
  void,
  RunError | PlatformError.PlatformError,
  FileSystem.FileSystem | Scope.Scope
> {
  const files = yield* FileSystem.FileSystem;
  const pending = yield* files.makeTempFileScoped({ directory: runFolder });

  yield* files.writeFileString(pending, JSON.stringify({ pid: process.pid }) + '\n');

  const create = files.link(pending, lock);

  yield* create.pipe(Effect.catchIf(exists, () => takeOver(lock, create)));

  yield* Effect.addFinalizer(() =>
    files.readFileString(lock).pipe(
      Effect.flatMap((text) =>
        Option.contains(owner(text), process.pid)
          ? files.remove(lock, { force: true })
          : Effect.void,
      ),
      Effect.ignore,
    ),
  );
});
