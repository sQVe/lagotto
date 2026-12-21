import { Effect, Layer, Queue } from 'effect';
import type { Scope } from 'effect';
import { NetAddress } from 'effect/net';
import type { ChildProcessSpawner } from 'effect/process';
import { RpcSerialization, RpcServer } from 'effect/rpc';
import { SocketServer } from 'effect/socket';
import type { Socket } from 'effect/socket';

import { readReview } from '../core/git.ts';
import { Reviews } from '../core/review.ts';

export type Connect = (socket: Effect.Effect<Socket.Socket>) => void;

export const host = Effect.fn('host')(function* (
  root: string,
): Effect.fn.Return<Connect, never, Scope.Scope | ChildProcessSpawner.ChildProcessSpawner> {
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

  const handlers = Reviews.toLayer({ readReview: () => readReview(root) });

  const protocol = RpcServer.layerProtocolSocketServer.pipe(
    Layer.provide([server, RpcSerialization.layerJson]),
  );

  const service = RpcServer.layer(Reviews).pipe(Layer.provide([handlers, protocol]));

  yield* Layer.build(service);

  return (socket) => {
    Queue.offerUnsafe(pending, socket);
  };
});
