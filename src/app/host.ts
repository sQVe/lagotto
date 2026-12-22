import { Effect, Layer, Queue, Scope, Exit, Semaphore } from 'effect';
import type { FileSystem } from 'effect';
import { NetAddress } from 'effect/net';
import type { ChildProcessSpawner } from 'effect/process';
import { RpcSerialization, RpcServer } from 'effect/rpc';
import { SocketServer } from 'effect/socket';
import type { Socket } from 'effect/socket';

import { readChoices, saveChoices } from '../core/choicesFile.ts';
import { readReview } from '../core/git.ts';
import { Reviews, ReviewError } from '../core/review.ts';

export type Connect = (socket: Effect.Effect<Socket.Socket>) => void;

export const host = Effect.fn('host')(function* (
  root: string,
  dataFolder: string,
): Effect.fn.Return<
  Connect,
  never,
  Scope.Scope | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> {
  const pending = yield* Queue.unbounded<Effect.Effect<Socket.Socket>>();

  const server = Layer.succeed(SocketServer.SocketServer)({
    address: NetAddress.unixPathAddress('lagotto'),
    run: (handle) =>
      Effect.forever(
        Effect.gen(function* () {
          const acquire = yield* Queue.take(pending);
          const socket = yield* acquire;

          yield* Effect.forkScoped(handle(socket));
        }),
      ).pipe(Effect.scoped),
  });

  const lifetime = yield* Effect.scope;

  const sessions = new Map<
    number,
    { scope: Scope.Closeable; review: Effect.Success<ReturnType<typeof readReview>> }
  >();

  // Keeps the order in which one window chose.
  const saving = Semaphore.makeUnsafe(1);

  const reloads = new Map<number, Semaphore.Semaphore>();

  const clear = Effect.fn('clear')(function* (id: number) {
    const previous = sessions.get(id);

    sessions.delete(id);

    if (previous) {
      yield* Scope.close(previous.scope, Exit.void);
    }
  });

  const disconnect = (id: number) => {
    reloads.delete(id);

    return Effect.uninterruptible(clear(id));
  };

  const handlers = Reviews.toLayer({
    readReview: (_, { client }) => {
      const gate = reloads.get(client.id) ?? Semaphore.makeUnsafe(1);

      reloads.set(client.id, gate);

      const reload = Effect.fnUntraced(function* (restore: typeof Effect.interruptible) {
        yield* clear(client.id);

        if (reloads.get(client.id) !== gate) {
          return yield* Effect.interrupt;
        }

        const scope = yield* Scope.fork(lifetime);

        const review = yield* restore(Scope.provide(readReview(root), scope)).pipe(
          Effect.onError(() => Scope.close(scope, Exit.void)),
        );

        if (reloads.get(client.id) !== gate) {
          yield* Scope.close(scope, Exit.void);

          return yield* Effect.interrupt;
        }

        sessions.set(client.id, { scope, review });

        return { branch: review.branch, base: review.base, files: review.files };
      });

      return gate.withPermit(Effect.uninterruptibleMask(reload));
    },
    readChoices: () => readChoices(dataFolder),
    // Reloading the page right after a choice must not stop the save.
    saveChoices: ({ changes }) =>
      Effect.uninterruptible(saving.withPermit(saveChoices(dataFolder, changes))),
    readBase: ({ index }, { client }) =>
      sessions.get(client.id)?.review.readBase(index) ??
      Effect.fail(new ReviewError({ message: 'Reload the review.' })),
    readPicture: ({ index, side }, { client }) =>
      sessions.get(client.id)?.review.readPicture(index, side) ??
      Effect.fail(new ReviewError({ message: 'Reload the review.' })),
    readPage: ({ index }, { client }) =>
      sessions.get(client.id)?.review.readPage(index) ??
      Effect.fail(new ReviewError({ message: 'Reload the review.' })),
    readPages: ({ indices }, { client }) =>
      sessions.get(client.id)?.review.readPages(indices) ??
      Effect.fail(new ReviewError({ message: 'Reload the review.' })),
  });

  const protocol = RpcServer.layerProtocolSocketServer.pipe(
    Layer.provide([server, RpcSerialization.layerJson]),
  );

  const service = RpcServer.layer(Reviews, { onDisconnect: disconnect }).pipe(
    Layer.provide([handlers, protocol]),
  );

  yield* Layer.build(service);

  return (socket) => {
    Queue.offerUnsafe(pending, socket);
  };
});
