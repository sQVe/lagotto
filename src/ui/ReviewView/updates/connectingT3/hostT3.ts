import { Clock, Effect, Layer, Schema } from 'effect';
import { Command } from 'effect/ui';

import { AwayBranch } from '../../../../core/t3/work.ts';
import { Connections } from '../../../reload/connections.ts';
import { ReviewMessage } from '../../definition.ts';
import { explain } from '../../host.ts';

/** Asks how the connection to T3 is, and what T3 does in these repositories. */
export const findT3 = Effect.fn('findT3')(function* (repositories: readonly string[]) {
  const { current } = yield* Connections;

  return yield* Effect.flatMap(current, (client) => client.findT3({ repositories })).pipe(
    Effect.timeout('30 seconds'),
    Effect.map((found) => ReviewMessage.FoundT3(found)),
  );
});

/** Connects to T3 with a code that the reader made there. */
export class ConnectT3 extends Command.Service<ConnectT3>()('lagotto/ui/ConnectT3', {
  args: { code: Schema.String, isElsewhere: Schema.Boolean },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      // The host gives up on T3 by itself, and then says what went wrong.
      return (asked) =>
        apart((client) => client.connectT3(asked)).pipe(
          Effect.match({
            onSuccess: (isHere) => ReviewMessage.AnsweredT3({ ...(isHere && { state: 'on' }) }),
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

/** Turns following on or off. */
export class FollowT3 extends Command.Service<FollowT3>()('lagotto/ui/FollowT3', {
  args: { isOn: Schema.Boolean },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { apart } = yield* Connections;

      return (asked) =>
        apart((client) => client.followT3(asked)).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.AnsweredFollow({ isOn: asked.isOn }),
            onFailure: (error) => ReviewMessage.AnsweredFollow({ problem: explain(error) }),
          }),
        );
    }),
  );
}

/** Notes when the reader went to a branch, after which an earlier thread in T3 does not count. */
export class NoteChoice extends Command.Service<NoteChoice>()('lagotto/ui/NoteChoice', {
  args: {},
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(() =>
      Effect.map(Clock.currentTimeMillis, (at) => ReviewMessage.WentByHand({ at })),
    ),
  );
}

/** What the connection to T3 needs from the host. */
export const t3Layer = Layer.mergeAll(
  ConnectT3.layer,
  DisconnectT3.layer,
  CheckOut.layer,
  FollowT3.layer,
  NoteChoice.layer,
);
