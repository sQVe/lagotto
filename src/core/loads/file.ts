import type { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

import { Duration, Effect, FileSystem, Option, Semaphore } from 'effect';

import { ReviewError } from '../review.ts';
import { branchFile } from '../savedFile/branchFile.ts';
import type { Place } from '../savedFile/branchFile.ts';
import { changeSaved, forgetSaved, isOlder, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import {
  addLoad,
  copiedBefore,
  loadsFormat,
  noLoads,
  noteCopy,
  sameLoad,
  startOf,
} from './loads.ts';
import type { Loads } from './loads.ts';

/** What the reader got on screen. */
interface Loaded {
  readonly opened: number;
  readonly base: string;
  readonly head: string;
  readonly print: string;
  readonly patch: Uint8Array;
}

interface Earlier {
  readonly opened: number;
  readonly base: string;
  readonly head: string;
  readonly patch: Buffer;
}

interface Remembered {
  /** What a copy of comments is noted with. */
  readonly id: string;
  /** What to compare with, when there is an earlier load. */
  readonly start?: Earlier & {
    /** Whether the reader copied comments then. */
    readonly isCopied: boolean;
  };
}

const keptDays = 90;
const keptFor = Duration.days(keptDays);
/** A day later, so nobody can be opening a branch that still counts while its file is emptied. */
const emptiedAfter = Duration.days(keptDays + 1);
/** A patch that no list names after this long is from a crash, not from a window that saves it now. */
const orphanedAfter = Duration.days(1);
const ownName = /^[\da-f]{64}\.json$/u;

/** The whole patch is in memory while it is compared. */
const mostBytes = 67_108_864;

const onlyReader = { folder: 0o700, file: 0o600 };

const compress = promisify(gzip);
const expand = promisify(gunzip);

const patchFile = (id: string) => id + '.patch.gz';

const failure = (reason: string) =>
  new ReviewError({
    message:
      'Lagotto could not keep a copy of these changes, so the next load cannot say what is new. ' +
      reason,
  });

/** The changes that were on screen, saved for each repository and branch. Each host makes one. */
export const savedLoads = (
  dataFolder: string,
): {
  /** Keeps what was loaded, and finds what to compare it with. */
  remember: (
    place: Place,
    loaded: Loaded,
  ) => Effect.Effect<Remembered, ReviewError, FileSystem.FileSystem>;
  noteCopy: (
    place: Place,
    copy: Loads['copies'][number],
  ) => Effect.Effect<void, ReviewError, FileSystem.FileSystem>;
  forgetOld: Effect.Effect<void, never, FileSystem.FileSystem>;
} => {
  const folder = dataFolder + '/loads';
  const turn = Semaphore.makeUnsafe(1);

  const fileNamed = (name: string): SavedFile<Loads> => ({
    folder,
    name,
    format: loadsFormat,
    empty: noLoads,
    turn,
    keptFor,
    words: {
      all: 'earlier changes',
      one: 'load',
      many: 'loads',
      instead: 'compares with nothing',
    },
  });

  const patchesOf = (name: string) => folder + '/' + name.replace(/\.json$/u, '');

  const readStart = Effect.fn('readStart')(
    function* (patches: string, { id, opened, base, head }: Loads['loads'][number]) {
      const files = yield* FileSystem.FileSystem;
      const compressed = yield* files.readFile(patches + '/' + patchFile(id));

      const patch = yield* Effect.tryPromise(() =>
        expand(compressed, { maxOutputLength: mostBytes }),
      );

      return { opened, base, head, patch };
    },
    (effect) => Effect.option(effect),
  );

  const removeUnlisted = Effect.fn('removeUnlisted')(
    function* (patches: string, { loads }: Loads) {
      const files = yield* FileSystem.FileSystem;
      const listed = new Set(loads.map(({ id }) => patchFile(id)));

      for (const name of yield* files.readDirectory(patches)) {
        const isOrphan =
          !listed.has(name) && (yield* isOlder({ folder: patches, name }, orphanedAfter));

        if (isOrphan) {
          yield* files.remove(patches + '/' + name);
        }
      }
    },
    (effect) => Effect.ignore(effect),
  );

  const remember = Effect.fn('remember')(function* (
    place: Place,
    { opened, base, head, print, patch }: Loaded,
  ) {
    if (patch.length > mostBytes) {
      return yield* failure('They are too large.');
    }

    const files = yield* FileSystem.FileSystem;
    const name = branchFile(place);
    const patches = patchesOf(name);
    const id = randomUUID();
    const target = patches + '/' + patchFile(id);
    const load = { id, opened, base, head, print };
    let before = noLoads;
    let saved = noLoads;

    yield* Effect.gen(function* () {
      const compressed = yield* Effect.tryPromise(() => compress(patch));

      yield* files.makeDirectory(patches, { recursive: true, mode: onlyReader.folder });
      yield* files.writeFile(target, compressed, { mode: onlyReader.file });

      // Also when nothing is new, because the time of the file says when its branch was last opened.
      yield* changeSaved(fileNamed(name), (current) => {
        before = current;
        saved = addLoad(current, load);

        return saved;
      });
    }).pipe(
      Effect.onError(() => Effect.ignore(files.remove(target))),
      Effect.mapError((error) =>
        error instanceof ReviewError
          ? error
          : failure('Check that you may change ' + folder + ' and that the disk has room.'),
      ),
    );

    const kept = new Set(saved.loads.map((one) => one.id));

    for (const { id: dropped } of [...before.loads, load].filter((one) => !kept.has(one.id))) {
      yield* Effect.ignore(files.remove(patches + '/' + patchFile(dropped)));
    }

    const shown = sameLoad(saved, load)?.id ?? id;
    const start = startOf(saved, shown);
    const found = start && Option.getOrUndefined(yield* readStart(patches, start));

    const isCopied = copiedBefore(saved, shown) !== undefined;

    yield* removeUnlisted(patches, saved);

    return { id: shown, ...(found ? { start: { ...found, isCopied } } : {}) };
  });

  const forgetOld = Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const names = yield* files.readDirectory(folder);

    for (const name of names.filter((entry) => ownName.test(entry))) {
      const file = fileNamed(name);

      if (yield* isOlder(file, emptiedAfter)) {
        yield* forgetSaved(file, emptiedAfter);
        // Another window can have opened the branch since, or a newer Lagotto wrote the file.
        const { saved, problem } = yield* readSaved(file);

        if (problem === undefined) {
          yield* removeUnlisted(patchesOf(name), saved);
        }
      }
    }
  }).pipe(Effect.ignore);

  return {
    remember,
    noteCopy: (place, copy) =>
      changeSaved(fileNamed(branchFile(place)), (saved) => noteCopy(saved, copy)),
    forgetOld,
  };
};
