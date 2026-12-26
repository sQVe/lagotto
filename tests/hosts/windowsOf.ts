import { Effect, Layer } from 'effect';
import { RpcClient } from 'effect/rpc';
import type { RpcClientError } from 'effect/rpc';
import { Socket } from 'effect/socket';

import type { Connect } from '../../src/app/host.ts';
import { clientProtocol, messageSocket } from '../../src/app/transport.ts';
import { Reviews } from '../../src/core/review.ts';

export type ReviewsClient = RpcClient.FromGroup<typeof Reviews, RpcClientError.RpcClientError>;

/** Opens a window of a host for as long as it is used. */
export const windowsOf =
  (connect: Connect) =>
  <A, E>(use: (client: ReviewsClient) => Effect.Effect<A, E>): Effect.Effect<A, E> =>
    Effect.gen(function* () {
      const channel = new MessageChannel();

      connect(messageSocket(channel.port2));
      const transport = Layer.effect(Socket.Socket, messageSocket(channel.port1));
      // A window can open while another one is, and must not share its connection.
      const protocol = Layer.fresh(clientProtocol.pipe(Layer.provide(transport)));

      const close = Effect.sync(() => {
        channel.port1.close();
      });

      return yield* RpcClient.make(Reviews).pipe(
        Effect.flatMap(use),
        Effect.scoped,
        Effect.provide(protocol),
        Effect.ensuring(close),
      );
    });
