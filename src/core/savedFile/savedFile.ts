import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';

import { Clock, Duration, Effect, FileSystem, Option, Predicate, Schedule } from 'effect';
import type { PlatformError, Semaphore } from 'effect';

import { ReviewError } from '../review.ts';
import type { Parsed, SavedFormat } from './format.ts';

/** A file that every window of every host reads and changes. */
export interface SavedFile<A> {
  readonly folder: string;
  readonly name: string;
  readonly format: SavedFormat<A>;
  readonly empty: A;
  /** Keeps saves in the order the reader made them, and lets a reload see the one just before it. */
  readonly turn: Semaphore.Semaphore;
  /** How long the file counts after somebody last touched it. Without this, forever. */
  readonly keptFor?: Duration.Duration;
  /** The reader cannot make the content again, so a file that cannot be read is never replaced. */
  readonly isIrreplaceable?: boolean;
  /** Whether nobody else on the computer may read it. */
  readonly isSecret?: boolean;
  readonly words: {
    readonly all: string;
    readonly one: string;
    readonly many: string;
    /** What happens when the file cannot be used. */
    readonly instead: string;
  };
}

interface Read<A> {
  readonly saved: A;
  readonly problem?: string;
}

export const pathOf = ({ folder, name }: Pick<SavedFile<unknown>, 'folder' | 'name'>): string =>
  folder + '/' + name;

const isMissing = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'NotFound');

// Systems differ in how they refuse to replace a folder that holds something.
const isTaken = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'DirectoryNotEmpty') ||
  Predicate.isTagged(error.reason, 'AlreadyExists');

/** Some network folders cannot do this, but still save. A full disk also shows up here. */
const cannotSync = ({ cause }: PlatformError.PlatformError) =>
  Predicate.hasProperty(cause, 'code') &&
  ['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes(String(cause.code));

const lostLock = (error: PlatformError.PlatformError | ReviewError) =>
  Predicate.isTagged(error, 'PlatformError') && isMissing(error);

export const isOlder = Effect.fn('isOlder')(
  function* (file: Pick<SavedFile<unknown>, 'folder' | 'name'>, than: Duration.Duration) {
    const files = yield* FileSystem.FileSystem;
    const { mtime } = yield* files.stat(pathOf(file));
    const now = yield* Clock.currentTimeMillis;

    return now - (Option.getOrUndefined(mtime)?.getTime() ?? now) > Duration.toMillis(than);
  },
  (effect) => Effect.orElseSucceed(effect, () => false),
);

/** The file itself, also when the reader has a link here to one that they keep elsewhere. */
const findFile = (
  path: string,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((files) =>
      files.realPath(path).pipe(
        Effect.catchIf(isMissing, () =>
          files.readLink(path).pipe(
            Effect.option,
            Effect.flatMap((target) =>
              Option.isSome(target)
                ? findFile(resolve(dirname(path), target.value))
                : Effect.succeed(path),
            ),
          ),
        ),
      ),
    ),
  );

const parse = <A>(
  file: SavedFile<A>,
): Effect.Effect<Parsed<A> | { readonly state: 'unreadable' }, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((files) => files.readFileString(pathOf(file))),
    Effect.map(file.format.parse),
    Effect.catchIf(isMissing, () => Effect.succeed({ state: 'saved' as const, saved: file.empty })),
    Effect.orElseSucceed(() => ({ state: 'unreadable' as const })),
  );

const read = Effect.fn('read')(function* <A>(file: SavedFile<A>) {
  const isExpired = file.keptFor !== undefined && (yield* isOlder(file, file.keptFor));
  const found = yield* parse(file);

  return isExpired && found.state === 'saved' ? { ...found, saved: file.empty } : found;
});

const describe = (
  state: 'damaged' | 'retired' | 'newer' | 'unreadable',
  file: Pick<SavedFile<unknown>, 'folder' | 'name' | 'words' | 'isIrreplaceable'>,
) => {
  const { all, one, many, instead } = file.words;
  const place = 'your ' + all + ' in ' + pathOf(file);
  const until = ' Until then it ' + instead + ' and saves no ' + many + '.';

  const replaced =
    file.isIrreplaceable === true
      ? ' Repair the file or move it away, so that Lagotto can go on.' + until
      : ' Lagotto ' + instead + ', and your next ' + one + ' replaces the file.';

  const problems = {
    damaged: place + ' are damaged.' + replaced,
    retired: place + ' are from an older Lagotto.' + replaced,
    newer: place + ' are from a newer Lagotto. Update Lagotto to use them.' + until,
    unreadable: 'Lagotto cannot open ' + place + '. Check that you may read the file.' + until,
  };

  const text = problems[state];

  return text.charAt(0).toUpperCase() + text.slice(1);
};

export const readSaved = <A>(
  file: SavedFile<A>,
): Effect.Effect<Read<A>, never, FileSystem.FileSystem> => {
  const slow = {
    saved: file.empty,
    problem:
      'Reading ' +
      pathOf(file) +
      ' takes too long. Lagotto ' +
      file.words.instead +
      '. Reload to try again.',
  };

  return file.turn.withPermit(read(file)).pipe(
    Effect.map((found) =>
      found.state === 'saved'
        ? { saved: found.saved }
        : { saved: file.empty, problem: describe(found.state, file) },
    ),
    Effect.timeoutOrElse({ duration: '5 seconds', orElse: () => Effect.succeed(slow) }),
  );
};

const abandonedAfter = 5000;

const onlyOwner = 0o600;

// A window holds the lock for a few milliseconds, so an old one is from a crash or a stalled save.
const removeAbandoned = Effect.fn('removeAbandoned')(
  function* (lock: string) {
    const files = yield* FileSystem.FileSystem;
    const now = yield* Clock.currentTimeMillis;

    for (const holder of yield* files.readDirectory(lock)) {
      const { mtime } = yield* files.stat(lock + '/' + holder);
      const age = Option.map(mtime, (taken) => Math.abs(now - taken.getTime()));

      if (Option.isSome(age) && age.value > abandonedAfter) {
        yield* files.remove(lock + '/' + holder);
      }
    }
  },
  (effect) => Effect.ignore(effect),
);

/**
 * Takes the lock and returns a file in it that only this save uses. A folder can only replace an
 * empty one, so the lock is held for as long as that file is there.
 */
const takeLock = Effect.fn('takeLock')(function* (folder: string, lock: string, isSecret: boolean) {
  const files = yield* FileSystem.FileSystem;
  const waiting = yield* files.makeTempDirectoryScoped({ directory: folder, prefix: 'saving-' });
  // A name used again could pass for a stalled save's own file.
  const name = '/' + randomUUID();

  const access = isSecret ? { mode: onlyOwner } : {};

  yield* files.writeFileString(waiting + name, '', access);

  const take = Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis);

    yield* files.utimes(waiting + name, now, now);

    return yield* files.rename(waiting, lock);
  });

  yield* take.pipe(
    Effect.tapError((error) => (isTaken(error) ? removeAbandoned(lock) : Effect.void)),
    Effect.retry({ while: isTaken, times: 400, schedule: Schedule.spaced('20 millis') }),
  );

  return lock + name;
});

/** Writes a file that is there, and waits until a power failure can no longer empty it. */
const write = Effect.fn('write')(function* (path: string, text: string) {
  const files = yield* FileSystem.FileSystem;
  // Must not create the file, which is gone when another window took over the lock.
  const file = yield* files.open(path, { flag: 'r+' });

  yield* file.writeAll(new TextEncoder().encode(text));
  yield* file.sync.pipe(Effect.catchIf(cannotSync, () => Effect.void));
}, Effect.scoped);

const replace = Effect.fn('replace')(function* <A>(
  file: SavedFile<A>,
  change: (saved: A) => A,
  isWanted: Effect.Effect<boolean, never, FileSystem.FileSystem> = Effect.succeed(true),
) {
  const files = yield* FileSystem.FileSystem;

  yield* files.makeDirectory(file.folder, { recursive: true });

  const path = yield* findFile(pathOf(file));

  const merge = Effect.fnUntraced(function* (held: string) {
    if (!(yield* isWanted)) {
      return undefined;
    }

    const found = yield* read(file);

    const isKept =
      found.state === 'newer' || found.state === 'unreadable' || file.isIrreplaceable === true;

    if (found.state !== 'saved' && isKept) {
      return yield* new ReviewError({ message: describe(found.state, file) });
    }

    const saved = found.state === 'saved' ? found.saved : file.empty;
    const text = file.format.format(change(saved));

    yield* write(held, text);

    // Replaces the file and lets go of the lock in one step.
    return yield* files.rename(held, path);
  });

  const save = Effect.acquireUseRelease(
    takeLock(dirname(path), path + '.lock', file.isSecret === true),
    merge,
    (held) => Effect.ignore(files.remove(held, { force: true })),
  ).pipe(Effect.scoped);

  return yield* save.pipe(Effect.retry({ while: lostLock, times: 3 }));
});

/**
 * Empties a file that nobody has read for a while. Deleting it could take a save made meanwhile along,
 * because only a replacement can tell that another window took over the lock.
 */
export const forgetSaved = <A>(
  file: SavedFile<A>,
  after: Duration.Duration,
): Effect.Effect<void, never, FileSystem.FileSystem> => {
  const forget = file.turn.withPermit(replace(file, () => file.empty, isOlder(file, after)));

  return isOlder(file, after).pipe(
    Effect.flatMap((old) => (old ? Effect.uninterruptible(forget) : Effect.void)),
    Effect.ignore,
  );
};

/** Changes what is saved now, which another window may have changed. */
export const changeSaved = <A>(
  file: SavedFile<A>,
  change: (saved: A) => A,
): Effect.Effect<void, ReviewError, FileSystem.FileSystem> => {
  const failure = new ReviewError({
    message:
      'Lagotto could not save your ' +
      file.words.one +
      ' in ' +
      pathOf(file) +
      '. Check that you may change the folder and that the disk has room.',
  });

  // Reloading the page right after a choice must not stop the save.
  return file.turn.withPermit(replace(file, change)).pipe(
    Effect.catchTag('PlatformError', () => Effect.fail(failure)),
    Effect.uninterruptible,
  );
};
