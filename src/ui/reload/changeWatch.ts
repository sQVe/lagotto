import { Duration, Effect, Option, Stream } from 'effect';

const shortestWait = Duration.seconds(2);

/** One look that hangs must not hide what changes after it for long. */
const longestWait = Duration.minutes(1);

/** So that looking takes a twentieth of the time, unless it is very slow. */
const waitForEach = 20;

/** Looks now and then for as long as somebody listens. A look can fail or have nothing to say. */
export const lookNowAndThen = <A, E, R>(
  look: Effect.Effect<A | null, E, R>,
): Stream.Stream<A, never, R> =>
  Stream.suspend(() => {
    let wait = Duration.zero;

    const next = Effect.gen(function* () {
      yield* Effect.sleep(wait);

      const [duration, found] = yield* look.pipe(
        Effect.timeout('30 seconds'),
        Effect.option,
        Effect.timed,
      );

      const fairWait = Duration.times(duration, waitForEach);

      wait = Duration.clamp(fairWait, { minimum: shortestWait, maximum: longestWait });

      return Option.getOrNull(found);
    });

    return Stream.fromEffectRepeat(next).pipe(Stream.filter((found) => found !== null));
  });
