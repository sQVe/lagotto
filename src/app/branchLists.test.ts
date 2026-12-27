import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber, FileSystem, Layer } from 'effect';
import { ChildProcessSpawner } from 'effect/process';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { branchLists } from './branchLists.ts';

const visit = { latest: [], find: () => undefined, before: () => undefined, foldersOf: () => [] };

const services = Layer.merge(
  FileSystem.layerNoop({}),
  Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {}),
);

const listsWith = (read: (repository: string) => Effect.Effect<unknown>) =>
  branchLists({
    opening: {
      hasOpened: () => true,
      list: (repository) => Effect.as(read(repository), []),
    },
    visits: { read: Effect.succeed(visit) },
    comments: { count: () => Effect.succeed(0) },
    choices: { hasOpened: () => Effect.succeed(true) },
  });

it.effect('lists two other projects at a time, and goes on when they hang', () =>
  Effect.gen(function* () {
    const started: string[] = [];
    const answer = yield* Deferred.make<boolean>();

    const list = listsWith((repository) =>
      Effect.suspend(() => {
        started.push(repository);

        return repository === 'healthy' ? Effect.void : Deferred.await(answer);
      }),
    );

    const slow = yield* Effect.forkChild(list('slow', undefined));

    yield* Effect.forkChild(list('stuck', undefined));

    const healthy = yield* Effect.forkChild(list('healthy', undefined));

    yield* TestClock.adjust('1 second');
    expect(started).toEqual(['slow', 'stuck']);

    yield* TestClock.adjust('1 second');
    expect(yield* Fiber.join(healthy)).toMatchObject({ branches: [] });

    // A project that only takes long still gets its list.
    yield* Deferred.succeed(answer, true);
    expect(yield* Fiber.join(slow)).toMatchObject({ branches: [] });
  }).pipe(Effect.provide(services)),
);

it.effect('stops reading a project when nobody waits for its list', () =>
  Effect.gen(function* () {
    let stopped = false;

    const list = listsWith(() =>
      Effect.onInterrupt(Effect.never, () =>
        Effect.sync(() => {
          stopped = true;
        }),
      ),
    );

    const asked = yield* Effect.forkChild(list('stuck', undefined));

    yield* TestClock.adjust('5 seconds');
    yield* Fiber.interrupt(asked);
    expect(stopped).toBe(true);
  }).pipe(Effect.provide(services)),
);
