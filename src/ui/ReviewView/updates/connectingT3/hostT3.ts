import { Effect, Layer, Schema } from 'effect';
import type { Cause } from 'effect';
import type { RpcClientError } from 'effect/rpc';
import { Command } from 'effect/ui';

import type { ReviewError } from '../../../../core/review.ts';
import { AwayBranch } from '../../../../core/t3/work.ts';
import { Connections } from '../../../reload/connections.ts';
import { ReviewMessage } from '../../definition.ts';
import { explain } from '../../host.ts';

/** Asks how the connection to T3 is, and what T3 does in these repositories. */
export const findT3 = Effect.fn('findT3')(function* (
  repositories: readonly string[],
): Effect.fn.Return<
  typeof ReviewMessage.Type,
  ReviewError | RpcClientError.RpcClientError | Cause.TimeoutError,
  Connections
> {
  const { current } = yield* Connections;

  return yield* Effect.flatMap(current, (client) => client.findT3({ repositories })).pipe(
    Effect.timeout('30 seconds'),
    Effect.map((found) => ReviewMessage.FoundT3(found)),
  );
});

/** Connects to T3 with a code that the reader made there. */
export class ConnectT3 extends Command.Service<ConnectT3>()('lagotto/ui/ConnectT3', {
  args: { code: Schema.String },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      // The host gives up on T3 by itself, and then says what went wrong.
      return ({ code }) =>
        apart((client) => client.connectT3({ code })).pipe(
          Effect.match({
            onSuccess: () => ReviewMessage.AnsweredT3({ state: 'on' }),
            onFailure: (error) => ReviewMessage.AnsweredT3({ problem: explain(error) }),
          }),
        );
    }),
  );
}

export class DisconnectT3 extends Command.Service<DisconnectT3>()('lagotto/ui/DisconnectT3', {
  args: {},
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      return () =>
        apart((client) => client.disconnectT3()).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.AnsweredT3({ state: 'off' }),
            // Lagotto forgets the connection first, so most of what goes wrong comes after that.
            onFailure: (error) =>
              ReviewMessage.AnsweredT3({ state: 'off', problem: explain(error) }),
          }),
        );
    }),
  );
}

/** Makes a worktree of a branch that another computer pushed. */
export class CheckOut extends Command.Service<CheckOut>()('lagotto/ui/CheckOut', {
  args: AwayBranch.fields,
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      return (away) =>
        apart((client) => client.checkOut(away)).pipe(
          Effect.match({
            onSuccess: (folder) => ReviewMessage.CheckedOut({ ...away, folder }),
            onFailure: (error) =>
              ReviewMessage.FailedCheckOut({ ...away, problem: explain(error) }),
          }),
        );
    }),
  );
}

/** What the connection to T3 needs from the host. */
export const t3Layer = Layer.mergeAll(ConnectT3.layer, DisconnectT3.layer, CheckOut.layer);
