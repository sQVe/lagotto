import { Duration, Effect, Option, Stream } from 'effect';

const shortestWait = Duration.seconds(2);

/** So that looking takes a twentieth of the time at most, also in a huge repository. */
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

      wait = Duration.max(shortestWait, Duration.times(duration, waitForEach));

      return Option.getOrNull(found);
    });

    return Stream.fromEffectRepeat(next).pipe(Stream.filter((found) => found !== null));
  });
