import { hash, randomUUID } from 'node:crypto';

import { Clock, Deferred, Effect, Exit, Fiber, Option, Scope, Struct } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { readReview } from '../core/git/git.ts';
import { openVersion } from '../core/git/since/since.ts';
import type { Since } from '../core/git/since/since.ts';
import type { savedLoads } from '../core/loads/file.ts';
import { ReviewError } from '../core/review.ts';
import type { EditedFile } from '../core/review.ts';
import type { Reading } from './openings.ts';
import type { Seen } from './since/view.ts';

export type OpenReview = Effect.Success<ReturnType<typeof readReview>>;

type File = typeof EditedFile.Type;

interface Comparison {
  readonly opened: number;
  readonly isCopied: boolean;
  readonly since: Since;
  readonly files: readonly File[];
}

/** What was loaded. Windows can show it in more than one view at once. */
export interface Loaded {
  readonly id: string;
  readonly scope: Scope.Closeable;
  readonly review: OpenReview;
  readonly opened: number;
  /** Differs once the worktree holds something else than just before the load. */
  readonly held: string;
  readonly seen: Seen;
  /** What the load is known by, once the changes are kept for a later one. */
  readonly remembered: Effect.Effect<string, ReviewError>;
  /** What is compared with an earlier load, unless there is none. */
  readonly comparison: Effect.Effect<Comparison | undefined, ReviewError>;
  /** How many windows show it. */
  sessions: number;
}

type Services = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;

interface LoadedReviews {
  /** Keeps the review that is read, until no window shows it. */
  readonly load: <E>(reading: Reading<E>) => Effect.Effect<Loaded, E | ReviewError, Services>;
  /** Goes on with a review that another window shows, which is there until that one closes. */
  readonly share: (id: string) => Effect.Effect<Loaded, ReviewError>;
  /** Deletes what was loaded once no window shows it. */
  readonly release: (loaded: Loaded) => Effect.Effect<void>;
  readonly noteCopy: (
    loaded: Loaded,
    copied: readonly { readonly id: string; readonly text: string }[],
  ) => Effect.Effect<void, ReviewError, Services>;
}

const sizeOf = (file: Omit<File, 'isAll'>, isAll: boolean): File => ({
  ...Struct.pick(file, ['path', 'status', 'group', 'additions', 'deletions']),
  ...(file.from === undefined ? {} : { from: file.from }),
  ...(file.quiet ? { quiet: Struct.pick(file.quiet, ['additions', 'deletions']) } : {}),
  isAll,
});

/** Another branch to compare with is no edit, so each has loads of its own. */
const placeOf = ({ place, base }: OpenReview) => ({ ...place, against: base });

/** The reviews that the windows of a host have loaded. */
export const loadedReviews = (
  loads: ReturnType<typeof savedLoads>,
  lifetime: Scope.Scope,
): LoadedReviews => {
  const known = new Map<string, Loaded>();

  /** Keeps the changes, and compares them with earlier ones. */
  const compare = Effect.fn('compare')(function* (
    review: OpenReview,
    opened: number,
    remembered: Deferred.Deferred<string, ReviewError>,
  ) {
    const keep = Effect.gen(function* () {
      const now = { base: review.mergeBase, patch: yield* review.readWhole };
      // What Git cannot open is still what was on screen.
      const version = Option.getOrUndefined(yield* Effect.option(openVersion(review, now)));
      const print = version?.print ?? now.base + ' ' + hash('sha256', now.patch, 'hex');
      const { head } = review;
      const kept = yield* loads.remember(placeOf(review), { ...now, head, opened, print });

      return { ...kept, version };
    });

    // The next load has to know what was on screen, also when the window closes at once.
    const { id, start, version } = yield* Effect.uninterruptible(keep);

    yield* Deferred.succeed(remembered, id);

    if (!start || !version) {
      return undefined;
    }

    // Its base can be gone, and then there is nothing to compare with.
    const since = Option.getOrUndefined(yield* Effect.option(version.compareSince(start)));

    if (!since) {
      return undefined;
    }

    // Only the diff as a window shows it says what hides with the whitespace changes.
    const { files } = since.edits > 0 ? yield* Effect.scoped(since.open([])) : { files: [] };

    const edited = files.map((file) => sizeOf(file, !since.wasChanged(file)));

    return { opened: start.opened, isCopied: start.isCopied, since, files: edited };
  });

  const load = Effect.fn('load')(function* <E>(reading: Reading<E>) {
    const scope = yield* Scope.fork(lifetime);

    return yield* Effect.gen(function* () {
      const opened = yield* Clock.currentTimeMillis;
      const { review, held } = yield* Scope.provide(reading, scope);
      // Closes after what is forked below, which can still be writing to its folder.
      const files = yield* Scope.fork(scope);
      const remembered = yield* Deferred.make<string, ReviewError>();

      const comparing = yield* compare(review, opened, remembered).pipe(
        Effect.onError((cause) => Deferred.failCause(remembered, cause)),
        Scope.provide(files),
        Effect.forkIn(scope),
      );

      const loaded: Loaded = {
        id: randomUUID(),
        scope,
        review,
        opened,
        held,
        seen: new Map(),
        remembered: Deferred.await(remembered),
        comparison: Fiber.join(comparing),
        sessions: 1,
      };

      known.set(loaded.id, loaded);

      return loaded;
    }).pipe(Effect.onError(() => Scope.close(scope, Exit.void)));
  });

  return {
    load,
    share: (id) =>
      Effect.suspend(() => {
        const loaded = known.get(id);

        if (!loaded) {
          return Effect.fail(new ReviewError({ message: 'Reload the review.' }));
        }

        loaded.sessions++;

        return Effect.succeed(loaded);
      }),
    release: Effect.fn('release')(function* (loaded: Loaded) {
      loaded.sessions--;

      if (loaded.sessions === 0) {
        known.delete(loaded.id);
        yield* Scope.close(loaded.scope, Exit.void);
      }
    }),
    noteCopy: Effect.fn('noteCopy')(function* ({ review, remembered }, copied) {
      const id = yield* remembered;
      const texts = copied.map((comment) => JSON.stringify([comment.id, comment.text])).toSorted();

      return yield* loads.noteCopy(placeOf(review), {
        load: id,
        print: hash('sha256', texts.join('\n'), 'hex'),
      });
    }),
  };
};
