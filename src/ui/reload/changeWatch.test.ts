import { it } from '@effect/vitest';
import { Clock, Effect, Stream } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { lookNowAndThen } from './changeWatch.ts';

/** Notes the second of each look. */
const start = Effect.fn('start')(function* (
  look: (nth: number) => Effect.Effect<string | null, string>,
) {
  const looks: number[] = [];
  const found: string[] = [];

  const noted = Effect.gen(function* () {
    looks.push((yield* Clock.currentTimeMillis) / 1000);

    return yield* look(looks.length);
  });

  yield* lookNowAndThen(noted).pipe(
    Stream.runForEach((one) => Effect.sync(() => found.push(one))),
    Effect.forkScoped,
  );

  yield* TestClock.adjust('0 seconds');

  return { looks, found };
});

it.effect('looks at once and then every two seconds', () =>
  Effect.gen(function* () {
    const { looks, found } = yield* start((nth) => Effect.succeed('look ' + nth));

    yield* TestClock.adjust('5 seconds');
    expect(looks).toEqual([0, 2, 4]);
    expect(found).toEqual(['look 1', 'look 2', 'look 3']);
  }).pipe(Effect.scoped),
);

it.effect('waits longer after a slow look', () =>
  Effect.gen(function* () {
    const { looks } = yield* start(() => Effect.as(Effect.sleep('1 second'), 'slow'));

    yield* TestClock.adjust('45 seconds');
    expect(looks).toEqual([0, 21, 42]);
  }).pipe(Effect.scoped),
);

it.effect('gives up on a look that hangs, and looks again a minute later', () =>
  Effect.gen(function* () {
    const { looks, found } = yield* start((nth) =>
      nth === 1 ? Effect.never : Effect.succeed('found'),
    );

    yield* TestClock.adjust('91 seconds');
    expect(looks).toEqual([0, 90]);
    expect(found).toEqual(['found']);
  }).pipe(Effect.scoped),
);

it.effect('goes on after a look that fails or has nothing to say', () =>
  Effect.gen(function* () {
    const answers = [Effect.fail('Busy'), Effect.succeed(null), Effect.succeed('found')];
    const { found } = yield* start((nth) => answers[nth - 1] ?? Effect.never);

    yield* TestClock.adjust('4 seconds');
    expect(found).toEqual(['found']);
  }).pipe(Effect.scoped),
);
