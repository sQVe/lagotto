import { Effect, Layer, Schema } from 'effect';
import { Command } from 'effect/ui';

import { Connections } from '../../../reload/connections.ts';
import { ReviewMessage } from '../../definition.ts';
import { explain } from '../../host.ts';

/** Asks whether Lagotto is connected to T3. */
export class FindT3 extends Command.Service<FindT3>()('lagotto/ui/FindT3', {
  args: {},
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return () =>
        Effect.flatMap(current, (client) => client.findT3()).pipe(
          Effect.timeout('30 seconds'),
          Effect.orElseSucceed(() => ({ state: 'missing' as const })),
          Effect.map((found) => ReviewMessage.FoundT3(found)),
        );
    }),
  );
}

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

/** What the connection to T3 needs from the host. */
export const t3Layer = Layer.mergeAll(FindT3.layer, ConnectT3.layer, DisconnectT3.layer);
