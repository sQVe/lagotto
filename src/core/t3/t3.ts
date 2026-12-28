import { Context, Effect, Fiber, Predicate, Schema, Semaphore } from 'effect';
import type { FileSystem } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { ReviewError } from '../review.ts';
import { savedFormat } from '../savedFile/format.ts';
import { changeSaved, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import { connectTo } from './mcp.ts';
import { findServer } from './server.ts';
import { cannotForget, signIn, signOut } from './signIn.ts';
import type { FoundT3, T3State } from './work.ts';

type Services = FileSystem.FileSystem | HttpClient.HttpClient;

/** The T3 on this computer, which the reader can let Lagotto read. */
export interface T3 {
  readonly find: Effect.Effect<typeof FoundT3.Type>;
  /** Takes a code that the reader made in T3. */
  readonly connect: (code: string) => Effect.Effect<void, ReviewError>;
  readonly disconnect: Effect.Effect<void, ReviewError>;
}

const Saved = Schema.Struct({
  token: Schema.optionalKey(Schema.String),
  /** How often the reader disconnected, after which a code from before does not count. */
  disconnects: Schema.optionalKey(Schema.Int),
});

const forget = (server: string | undefined, token: string | undefined) => {
  if (token === undefined) {
    return Effect.void;
  }

  return server === undefined ? Effect.fail(cannotForget) : signOut(server, token);
};

/** Goes on when the window closes, which must not leave a sign-in behind that nobody has. */
const finish = <A, E, R>(change: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Effect.forkDetach(change), Fiber.join);

export const makeT3 = Effect.fn('makeT3')(function* (
  dataFolder: string,
): Effect.fn.Return<T3, never, Services> {
  const given = yield* Effect.context<Services>();

  // A redirect could take the sign-in to another computer.
  const client = HttpClient.transform(Context.get(given, HttpClient.HttpClient), (sending) =>
    Effect.provideService(sending, FetchHttpClient.RequestInit, { redirect: 'error' }),
  );

  const services = Context.add(given, HttpClient.HttpClient, client);

  const file: SavedFile<typeof Saved.Type> = {
    folder: dataFolder,
    name: 't3.json',
    format: savedFormat(1, new Map([[1, Saved]])),
    empty: {},
    turn: Semaphore.makeUnsafe(1),
    isSecret: true,
    words: {
      all: 'sign-ins to T3',
      one: 'sign-in to T3',
      many: 'sign-ins to T3',
      instead: 'stays apart from T3',
    },
  };

  const look = Effect.fnUntraced(function* (
    token: string | undefined,
  ): Effect.fn.Return<T3State, never, Services> {
    const server = yield* findServer;

    if (token === undefined) {
      return server === undefined ? 'missing' : 'off';
    }

    if (server === undefined) {
      return 'stopped';
    }

    return yield* connectTo(server + '/mcp', token).pipe(
      Effect.match({
        onSuccess: () => 'on' as const,
        onFailure: (error) =>
          Predicate.isTagged(error, 'SignInEnded') ? ('ended' as const) : ('stopped' as const),
      }),
    );
  });

  const find = Effect.gen(function* () {
    const { saved, problem } = yield* readSaved(file);
    const state = yield* look(saved.token);

    return { state, ...(problem !== undefined && { problem }) };
  });

  /** Changes what is saved, and gives what was there. Another Lagotto can change it meanwhile. */
  const change = Effect.fnUntraced(function* (
    next: (saved: typeof Saved.Type) => typeof Saved.Type,
  ) {
    let before: typeof Saved.Type = {};

    yield* changeSaved(file, (saved) => {
      before = saved;

      return next(saved);
    });

    return before;
  });

  const connect = Effect.fnUntraced(function* (code: string) {
    // A code works once, so find out first whether its sign-in can be saved.
    const asked = yield* change((saved) => saved);
    const server = yield* findServer;

    if (server === undefined) {
      return yield* new ReviewError({ message: 'T3 is not running on this computer.' });
    }

    const token = yield* signIn(server, code);
    const isWanted = (saved: typeof Saved.Type) => saved.disconnects === asked.disconnects;

    const before = yield* change((saved) => (isWanted(saved) ? { ...saved, token } : saved)).pipe(
      Effect.tapError(() => Effect.ignore(forget(server, token))),
    );

    if (!isWanted(before)) {
      yield* forget(server, token);

      return yield* new ReviewError({ message: 'You disconnected T3 meanwhile.' });
    }

    return yield* forget(server, before.token);
  });

  const disconnect = Effect.gen(function* () {
    const server = yield* findServer;
    const { token } = yield* change(({ disconnects = 0 }) => ({ disconnects: disconnects + 1 }));

    yield* forget(server, token);
  });

  return {
    find: Effect.provideContext(find, services),
    connect: (code) => Effect.provideContext(finish(connect(code)), services),
    disconnect: Effect.provideContext(finish(disconnect), services),
  };
});
