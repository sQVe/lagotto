import { Context, Effect, Fiber, Schema, Semaphore } from 'effect';
import type { FileSystem } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

import { ReviewError } from '../review.ts';
import { savedFormat } from '../savedFile/format.ts';
import { changeSaved, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import { Computer, findCandidates, findComputer, isLink } from './link.ts';
import { findServer } from './server.ts';
import { signIn } from './signIn.ts';
import type { Look } from './threads.ts';
import { watchComputers } from './watch.ts';
import type { OtherComputer } from './work.ts';

type Services = FileSystem.FileSystem | HttpClient.HttpClient;

/** What goes on in T3 on all connected computers. The state is that of this one. */
interface Found extends Look {
  /** Why the saved sign-ins do not count. */
  readonly problem?: string;
  readonly others: readonly OtherComputer[];
  readonly isFollowing: boolean;
}

/** The T3 on this computer and on others, which the reader can let Lagotto read. */
export interface T3 {
  readonly find: Effect.Effect<Found>;
  /**
   * Takes a code or a link that the reader made in T3. Only a link says which computer it is for, so
   * the reader says whether a code is for another one. Answers whether it was for this computer.
   */
  readonly connect: (code: string, isElsewhere: boolean) => Effect.Effect<boolean, ReviewError>;
  /** Forgets all computers. */
  readonly disconnect: Effect.Effect<void, ReviewError>;
  /** Turns following on or off. */
  readonly follow: (isOn: boolean) => Effect.Effect<void, ReviewError>;
}

const Saved = Schema.Struct({
  token: Schema.optionalKey(Schema.String),
  others: Schema.optionalKey(
    Schema.Array(Schema.Struct({ ...Computer.fields, token: Schema.String })),
  ),
  isFollowing: Schema.optionalKey(Schema.Boolean),
  /** How often the reader disconnected, after which a code from before does not count. */
  disconnects: Schema.optionalKey(Schema.Int),
});

const usualPause = 1000;

/** T3 lets no program end such a sign-in, not even its own. */
const stillThere = new ReviewError({
  message:
    'Disconnected. T3 still lists a sign-in for Lagotto on each computer that was connected, under Settings, Sharing & access. Revoke it there, or it ends by itself within 30 days.',
});

/** Another window can have disconnected meanwhile. A later connection must not follow by itself. */
const withFollowing = (saved: typeof Saved.Type, isFollowing: boolean): typeof Saved.Type => {
  const isConnected = saved.token !== undefined || saved.others !== undefined;

  return { ...saved, isFollowing: isFollowing && isConnected };
};

/** Adds the sign-in of a computer, in place of the one before. Nothing stands for this one. */
const withComputer = (
  saved: typeof Saved.Type,
  computer: typeof Computer.Type | undefined,
  token: string,
): typeof Saved.Type => {
  if (computer === undefined) {
    return { ...saved, token };
  }

  const kept = (saved.others ?? []).filter(({ id }) => id !== computer.id);

  return { ...saved, others: [...kept, { ...computer, token }] };
};

/** Goes on when the window closes, which must not leave a sign-in behind that nobody has. */
const finish = <A, E, R>(change: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Effect.forkDetach(change), Fiber.join);

export const makeT3 = Effect.fn('makeT3')(function* (
  dataFolder: string,
  /** The shortest wait between two looks at a computer, in milliseconds. */
  pause?: number,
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

  const watch = watchComputers(pause ?? usualPause);

  const lookHere = Effect.fnUntraced(function* (
    token: string | undefined,
  ): Effect.fn.Return<Look, never, Services> {
    const origin = yield* findServer;

    if (token === undefined) {
      return { state: origin === undefined ? 'missing' : 'off', threads: [] };
    }

    return origin === undefined
      ? { state: 'stopped', threads: [] }
      : yield* watch({ origin, token });
  });

  const find = Effect.gen(function* () {
    const {
      saved: { token, others: added = [], isFollowing = false },
      problem,
    } = yield* readSaved(file);

    const lookThere = ({ name, origin, token: own }: (typeof added)[number]) =>
      watch({ origin, token: own, computer: name });

    const [here, there] = yield* Effect.all(
      [lookHere(token), Effect.forEach(added, lookThere, { concurrency: 'unbounded' })],
      { concurrency: 'unbounded' },
    );

    const all = [here, ...there];

    const [opened] = all
      .flatMap((one) => one.opened ?? [])
      .toSorted((one, other) => other.at - one.at);

    return {
      state: here.state,
      threads: all
        .flatMap(({ threads }) => threads)
        .toSorted((one, other) => other.openedAt - one.openedAt),
      others: added.map(({ name }, index) => ({ name, state: there[index]?.state ?? 'stopped' })),
      isFollowing,
      ...(opened && { opened }),
      ...(problem !== undefined && { problem }),
    };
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

  const signInByLink = Effect.fnUntraced(function* (code: string) {
    const server = yield* findServer;
    const computer = yield* findComputer(code, server);
    const origin = computer?.origin ?? server;

    if (origin === undefined) {
      return yield* new ReviewError({ message: 'T3 is not running on this computer.' });
    }

    return { computer, token: yield* signIn(origin, code) };
  });

  /** A code does not say which computer it is for, and the others refuse it. */
  const signInElsewhere = Effect.fnUntraced(function* (code: string) {
    const { answering, silent } = yield* findCandidates;

    const tryAt = (computer: typeof Computer.Type) =>
      Effect.map(signIn(computer.origin, code), (token) => ({ computer, token }));

    const unreached = new ReviewError({
      message: 'Lagotto could not reach ' + silent.join(' or ') + '. Try again.',
    });

    // The code can be for one that did not answer.
    const last = silent.length > 0 ? [Effect.fail(unreached)] : [];

    return yield* Effect.firstSuccessOf([...answering.map(tryAt), ...last]);
  });

  const connect = Effect.fnUntraced(function* (code: string, isElsewhere: boolean) {
    // A code works once, so find out first whether its sign-in can be saved.
    const asked = yield* change((saved) => saved);
    const isOnlyCode = isElsewhere && !isLink(code);
    const { computer, token } = yield* isOnlyCode ? signInElsewhere(code) : signInByLink(code);
    const isWanted = (saved: typeof Saved.Type) => saved.disconnects === asked.disconnects;

    const before = yield* change((saved) =>
      isWanted(saved) ? withComputer(saved, computer, token) : saved,
    );

    return isWanted(before) ? computer === undefined : yield* stillThere;
  });

  const disconnect = Effect.gen(function* () {
    const { token, others } = yield* change(({ disconnects = 0 }) => ({
      disconnects: disconnects + 1,
    }));

    return token === undefined && others === undefined ? undefined : yield* stillThere;
  });

  return {
    find: Effect.provideContext(find, services),
    connect: (code, isElsewhere) =>
      Effect.provideContext(finish(connect(code, isElsewhere)), services),
    disconnect: Effect.provideContext(finish(disconnect), services),
    follow: (isFollowing) =>
      Effect.provideContext(
        finish(Effect.asVoid(change((saved) => withFollowing(saved, isFollowing)))),
        services,
      ),
  };
});
