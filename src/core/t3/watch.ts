import { Clock, Effect, Fiber } from 'effect';
import type { Duration, FileSystem } from 'effect';
import type { HttpClient } from 'effect/http';

import { look } from './threads.ts';
import type { Look, OpenedPlace, Source } from './threads.ts';

type Services = FileSystem.FileSystem | HttpClient.HttpClient;

/** What was last found on a computer. */
interface Watched {
  /** Its thread was opened by the clock of this computer. */
  found: Look;
  /** When the thread was opened by the clock there, once a look worked. */
  openedAt: number | undefined;
  /** When the last look that worked began, and when it ended. */
  began: number;
  answered: number;
  /** When it is time to look again. */
  until: number;
  looking: Fiber.Fiber<void> | undefined;
}

/** T3 on this computer answers soon, or says that it does not. */
const longestHere = '10 seconds';
/** Another computer can be slow or away, and must not hold up what goes on in this one. */
const longestThere = '1 second';
/** A computer that has not answered for this long has no states any more. */
const longestSilence = 15_000;
/** A look that takes longer is followed by a longer pause, so that T3 has little to do. */
const usualLook = 100;
const mostPauses = 2;
/** How many usual pauses to wait after a look that took so many milliseconds. */
const pausesAfter = (took: number) => Math.min(Math.max(took / usualLook, 1), mostPauses);

/** The thread that was opened last, by the clock of this computer. */
const openedIn = (
  { found, openedAt: last, began }: Watched,
  { opened }: Look,
  /** When a look at another computer ended. Its clock can be wrong, so that one does not count. */
  endedThere: number | undefined,
): OpenedPlace => {
  const openedAt = opened?.at ?? 0;
  const before = found.opened?.at ?? 0;

  if (last !== undefined && openedAt <= last) {
    // The thread that was opened last can be gone, and the one before it is not new.
    return openedAt === last ? { ...opened, at: before } : { at: before };
  }

  if (endedThere === undefined) {
    return { ...opened, at: openedAt };
  }

  // It was opened between these two looks. Nobody knows when, for one from before the first look.
  const at = last === undefined ? 0 : Math.min(Math.max(openedAt, began), endedThere);

  return { ...opened, at };
};

/** Watches computers, each at its own pace. All windows share what is known. */
export const watchComputers = (
  /** The shortest wait between two looks, in milliseconds. */
  pause: number,
): ((source: Source) => Effect.Effect<Look, never, Services>) => {
  /** By sign-in, because T3 can get another address when it starts again. */
  const watched = new Map<string, Watched>();

  const lookAgain = Effect.fnUntraced(function* (known: Watched, source: Source) {
    const isAway = source.computer !== undefined;
    const began = yield* Clock.currentTimeMillis;
    const found = yield* look(source);
    const ended = yield* Clock.currentTimeMillis;

    known.until = ended + pause * pausesAfter(ended - began);

    if (found.state !== 'on') {
      // One that does not answer now can go on with its work.
      const isKept = isAway && found.state === 'stopped';
      const { threads } = isKept ? known.found : found;

      // What was open before a sign-in ended says nothing about now.
      known.found =
        found.state === 'ended' ? found : { ...known.found, state: found.state, threads };

      return;
    }

    const endedThere = isAway ? ended : undefined;

    known.found = { ...found, opened: openedIn(known, found, endedThere) };
    known.openedAt = Math.max(known.openedAt ?? 0, found.opened?.at ?? 0);
    known.began = began;
    known.answered = ended;
  });

  /** Looks at a computer when it is time to, and waits a moment for what comes of it. */
  return Effect.fnUntraced(function* (source) {
    const now = yield* Clock.currentTimeMillis;

    const known: Watched = watched.get(source.token) ?? {
      found: { state: 'on', threads: [] },
      openedAt: undefined,
      began: now,
      answered: now,
      until: now,
      looking: undefined,
    };

    watched.set(source.token, known);

    if (known.looking === undefined && now >= known.until) {
      const looking = lookAgain(known, source).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            known.looking = undefined;
          }),
        ),
      );

      known.looking = yield* Effect.forkDetach(looking);
    }

    if (known.looking) {
      const longest: Duration.Input = source.computer === undefined ? longestHere : longestThere;

      yield* Effect.timeoutOption(Fiber.await(known.looking), longest);
    }

    const isSilent = now - known.answered >= longestSilence;

    return isSilent ? { ...known.found, threads: [] } : known.found;
  });
};
