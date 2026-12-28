import { Context, Effect, Exit, Layer, Scope } from 'effect';
import { RpcClient } from 'effect/rpc';

import { ReviewError, Reviews } from '../../core/review.ts';

const connect = RpcClient.make(Reviews);

type Client = Effect.Success<typeof connect>;

/** Longer than any request waits for its answer, so nothing still needs the connection. */
const closeDelay = '35 seconds';

/**
 * The connections to the review host. Each holds one version of the review, so a newer one can be
 * read while the older one is still in use.
 */
export class Connections extends Context.Service<
  Connections,
  {
    /** Opens a connection for a version, and closes it again when its review cannot be read. */
    readonly open: <A, E>(
      version: number,
      read: (client: Client) => Effect.Effect<A, E>,
    ) => Effect.Effect<A, E>;
    /** Makes a version the current one. The others close once nothing uses them. */
    readonly use: (version: number) => Effect.Effect<void>;
    readonly at: (version: number) => Effect.Effect<Client, ReviewError>;
    readonly current: Effect.Effect<Client, ReviewError>;
    /** Asks something that is not about a version, and can take as long as it needs. */
    readonly apart: <A, E>(ask: (client: Client) => Effect.Effect<A, E>) => Effect.Effect<A, E>;
  }
>()('lagotto/ui/Connections') {
  static readonly layer = (protocol: Layer.Layer<RpcClient.Protocol>): Layer.Layer<Connections> =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const lifetime = yield* Effect.scope;
        const opened = new Map<number, { client: Client; scope: Scope.Closeable }>();
        let used = -1;
        let latest = -1;

        const close = Effect.fn('close')(function* (version: number, scope: Scope.Closeable) {
          // The start page begins again with the first version, which must not close with the older.
          if (opened.get(version)?.scope === scope) {
            opened.delete(version);
          }

          yield* Scope.close(scope, Exit.void);
        });

        /** Closes every version that this is true for by now. */
        const closeWhere = (isOver: (version: number) => boolean) => {
          const over = Array.from(opened).filter(([version]) => isOver(version));

          return Effect.forEach(over, ([version, { scope }]) => close(version, scope));
        };

        const keep = Effect.fn('keep')(function* (
          version: number,
          connection: { client: Client; scope: Scope.Closeable },
        ) {
          yield* closeWhere((other) => other === version);
          opened.set(version, connection);
        });

        const at = (version: number) =>
          Effect.suspend(() => {
            const connection = opened.get(version);

            return connection
              ? Effect.succeed(connection.client)
              : Effect.fail(new ReviewError({ message: 'The review is closed. Load it again.' }));
          });

        const connectIn = Effect.fnUntraced(function* (scope: Scope.Scope) {
          const context = yield* Layer.buildWithScope(Layer.fresh(protocol), scope);

          return yield* connect.pipe(Effect.provideContext(context), Scope.provide(scope));
        });

        const open = <A, E>(version: number, read: (client: Client) => Effect.Effect<A, E>) =>
          Effect.gen(function* () {
            // A version that was read but never shown.
            const closeUnused = closeWhere((other) => other > used);

            latest = version;
            yield* closeUnused;

            const scope = yield* Scope.fork(lifetime);

            return yield* Effect.gen(function* () {
              const client = yield* connectIn(scope);
              const result = yield* read(client);

              // The reader asked for a later one meanwhile, so nothing will use this one.
              if (version < latest) {
                yield* Scope.close(scope, Exit.void);
              } else {
                yield* keep(version, { client, scope });
              }

              return result;
            }).pipe(Effect.onError(() => Scope.close(scope, Exit.void)));
          });

        return {
          open,
          at,
          current: Effect.suspend(() => at(used)),
          apart: (ask) =>
            Effect.scope.pipe(Effect.flatMap(connectIn), Effect.flatMap(ask), Effect.scoped),
          use: Effect.fnUntraced(function* (version) {
            used = version;

            yield* closeWhere((other) => other !== version).pipe(
              Effect.delay(closeDelay),
              Effect.forkIn(lifetime),
            );
          }),
        };
      }),
    );
}
