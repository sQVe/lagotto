import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber, Layer } from 'effect';
import { RpcClient, RpcSerialization } from 'effect/rpc';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { ReviewError } from '../../core/review.ts';
import { Connections } from './connections.ts';

/** Connections to a host that never answers, which note when they open and close. */
const prepare = Effect.fn('prepare')(function* () {
  const open = new Set<number>();
  let opened = 0;

  const connect = Effect.gen(function* () {
    const { codecFor } = yield* RpcSerialization.RpcSerialization;
    const number = opened++;

    yield* Effect.acquireRelease(
      Effect.sync(() => open.add(number)),
      () => Effect.sync(() => open.delete(number)),
    );

    return yield* RpcClient.Protocol.make(() =>
      Effect.succeed({
        send: () => Effect.void,
        supportsAck: true,
        supportsTransferables: false,
        codecFor,
      }),
    );
  });

  const protocol = Layer.effect(RpcClient.Protocol, connect).pipe(
    Layer.provide(RpcSerialization.layerJson),
  );

  const context = yield* Layer.build(Connections.layer(protocol));
  const connections = yield* Connections.pipe(Effect.provideContext(context));

  return { connections, listOpen: () => Array.from(open) };
});

const failure = new ReviewError({ message: 'No base' });

it.effect('keeps the older version open for requests that still wait for an answer', () =>
  Effect.gen(function* () {
    const { connections, listOpen } = yield* prepare();
    const older = yield* connections.open(0, Effect.succeed);

    yield* connections.use(0);
    const newer = yield* connections.open(1, Effect.succeed);

    expect(yield* connections.current).toBe(older);

    yield* connections.use(1);
    expect(yield* connections.current).toBe(newer);
    expect(yield* connections.at(0)).toBe(older);

    yield* TestClock.adjust('34 seconds');
    expect(listOpen()).toEqual([0, 1]);

    yield* TestClock.adjust('1 second');
    expect(listOpen()).toEqual([1]);
    expect(yield* Effect.flip(connections.at(0))).toBeInstanceOf(ReviewError);
  }).pipe(Effect.scoped),
);

it.effect('closes a version that cannot be read, and stays with the older one', () =>
  Effect.gen(function* () {
    const { connections, listOpen } = yield* prepare();
    const older = yield* connections.open(0, Effect.succeed);

    yield* connections.use(0);
    const error = yield* Effect.flip(connections.open(1, () => Effect.fail(failure)));

    expect(error).toBe(failure);
    expect(listOpen()).toEqual([0]);
    expect(yield* connections.current).toBe(older);
  }).pipe(Effect.scoped),
);

it.effect('closes a version that was read but never shown when another one opens', () =>
  Effect.gen(function* () {
    const { connections, listOpen } = yield* prepare();

    yield* connections.open(0, Effect.succeed);
    yield* connections.use(0);
    yield* connections.open(1, Effect.succeed);
    yield* connections.open(2, Effect.succeed);

    expect(listOpen()).toEqual([0, 2]);
  }).pipe(Effect.scoped),
);

it.effect('closes a version that was read after a later one opened', () =>
  Effect.gen(function* () {
    const { connections, listOpen } = yield* prepare();
    const answer = yield* Deferred.make<string>();

    yield* connections.open(0, Effect.succeed);
    yield* connections.use(0);

    const slow = yield* Effect.forkChild(
      connections.open(1, () => Deferred.await(answer)),
      {
        startImmediately: true,
      },
    );

    yield* connections.open(2, Effect.succeed);
    yield* connections.use(2);
    yield* Deferred.succeed(answer, 'late');
    yield* Fiber.join(slow);

    expect(listOpen()).toEqual([0, 2]);
  }).pipe(Effect.scoped),
);

it.effect('begins again with the first version, which the end of the older one leaves open', () =>
  Effect.gen(function* () {
    const { connections, listOpen } = yield* prepare();

    yield* connections.open(0, Effect.succeed);
    yield* connections.use(0);
    yield* connections.open(1, Effect.succeed);
    yield* connections.use(1);

    const again = yield* connections.open(0, Effect.succeed);

    yield* connections.use(0);
    expect(listOpen()).toEqual([1, 2]);

    yield* TestClock.adjust('35 seconds');
    expect(listOpen()).toEqual([2]);
    expect(yield* connections.current).toBe(again);
  }).pipe(Effect.scoped),
);
