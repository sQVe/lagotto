import { Clock, Effect, Fiber, FileSystem, Option, Schema, Semaphore } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';

import { ReviewError } from '../review.ts';
import { savedFormat } from '../savedFile/format.ts';
import { changeSaved, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import { Computer, findComputer } from './link.ts';
import { findServer } from './server.ts';
import { cannotReach, codeIn, readsOnly, refusedCode } from './signIn.ts';
import type { Thread } from './threads.ts';
import type { FollowedComputer, FollowState } from './work.ts';

type Services = FileSystem.FileSystem | HttpClient.HttpClient;

/** Where a thread works, and when the reader opened it by the clock of this computer. */
type OpenedPlace = Thread['place'] & { readonly at: number };

interface Opened {
  readonly state: FollowState;
  /** The thread that the reader opened last. */
  readonly opened?: OpenedPlace;
}

interface Found extends Opened {
  /** Why the saved sign-in does not count. */
  readonly problem?: string;
  readonly others?: readonly FollowedComputer[];
}

/** What was last found on another computer. */
interface Watched {
  found: Opened;
  /** When the thread was opened by the clock there, once a look worked. */
  openedAt: number | undefined;
  /** When the last look that worked began. */
  began: number;
  /** When it is time to look again. */
  until: number;
  looking: Fiber.Fiber<void> | undefined;
}

/** Finds the thread that the reader has open in T3. */
export interface OpenedThreads {
  readonly find: Effect.Effect<Found, never, Services>;
  /** Turns it on or off. A code or a link from T3 adds the computer that it is for. */
  readonly turn: (
    isOn: boolean,
    code: string | undefined,
  ) => Effect.Effect<void, ReviewError, Services>;
  /** Answers whether there was a sign-in, which only the reader can end in T3. */
  readonly forget: Effect.Effect<boolean, ReviewError, Services>;
}

/** T3 lets no program end the sign-in that finds what is open, not even its own. */
export const stillThere: ReviewError = new ReviewError({
  message:
    'Disconnected. Each computer that Lagotto followed still lists a sign-in for it in T3, under Settings, Sharing & access. Revoke it there, or it ends by itself within 30 days.',
});

const Other = Schema.Struct({ ...Computer.fields, token: Schema.String });

const Version1 = Schema.Struct({
  token: Schema.optionalKey(Schema.String),
  isOn: Schema.optionalKey(Schema.Boolean),
  /** How often the reader disconnected, after which a code from before does not count. */
  disconnects: Schema.optionalKey(Schema.Int),
});

const Saved = Schema.Struct({
  ...Version1.fields,
  others: Schema.optionalKey(Schema.Array(Other)),
});

const Token = Schema.Struct({ access_token: Schema.String, scope: Schema.String });

const Listed = Schema.Struct({
  projects: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      workspaceRoot: Schema.String,
      repositoryIdentity: Schema.optional(
        Schema.NullOr(Schema.Struct({ canonicalKey: Schema.String })),
      ),
    }),
  ),
  threads: Schema.Array(
    Schema.Struct({
      projectId: Schema.String,
      worktreePath: Schema.NullOr(Schema.String),
      branch: Schema.optional(Schema.NullOr(Schema.String)),
      status: Schema.String,
      opens: Schema.optional(Schema.NullOr(Schema.Struct({ openedAt: Schema.Finite }))),
    }),
  ),
});

const longestRequest = '10 seconds';
/** Another computer can be slow or away, and must not hold up what is open on this one. */
const longestWait = '1 second';
/** A look that takes longer is followed by a longer pause, so that T3 has little to do. */
const usualLook = 100;
const mostPauses = 2;
/** How many usual pauses to wait after a look that took so many milliseconds. */
const pausesAfter = (took: number) => Math.min(Math.max(took / usualLook, 1), mostPauses);
const success = 200;
const serverError = 500;
const unauthorized = 401;
const forbidden = 403;

/** Trades a code for a sign-in that can only read, whatever the code itself allows. */
const signIn = (origin: string, code: string) =>
  HttpClientRequest.post(origin + '/oauth/token').pipe(
    HttpClientRequest.bodyUrlParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: codeIn(code),
      subject_token_type: 'urn:t3:params:oauth:token-type:environment-bootstrap',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      scope: readsOnly,
      client_label: 'Lagotto',
    }),
    HttpClient.execute,
    Effect.timeout(longestRequest),
    Effect.mapError(() => cannotReach),
    Effect.flatMap((response) =>
      HttpClientResponse.schemaBodyJson(Token)(response).pipe(
        Effect.filterOrFail(({ scope }) => response.status === success && scope === readsOnly),
        Effect.timeout(longestRequest),
        Effect.mapError(() => refusedCode),
      ),
    ),
    Effect.map(({ access_token: token }) => token),
  );

const latestIn = (
  { projects, threads }: typeof Listed.Type,
  /** The name of another computer. A folder there means nothing here. */
  computer: string | undefined,
): OpenedPlace | undefined => {
  const [latest] = threads
    .flatMap((thread) => (thread.opens ? [{ ...thread, at: thread.opens.openedAt }] : []))
    .toSorted((one, other) => other.at - one.at);

  if (latest === undefined) {
    return undefined;
  }

  const { at, branch, projectId, status, worktreePath } = latest;
  const project = projects.find(({ id }) => id === projectId);

  if (computer !== undefined) {
    const remote = project?.repositoryIdentity?.canonicalKey;

    return remote !== undefined && typeof branch === 'string'
      ? { elsewhere: { computer, remote, branch }, at }
      : { at };
  }

  // It gets a worktree of its own soon, and must not be taken for one of the project until then.
  const isComing = worktreePath === null && status === 'preparing';
  const root = isComing ? undefined : project?.workspaceRoot;
  const folder = worktreePath ?? root;

  return folder === undefined ? { at } : { folder, at };
};

/** Reads the list that T3 has for its own apps. No tool for other programs says what is open. */
const look = Effect.fn('lookAtOpened')(
  function* (
    origin: string,
    token: string,
    computer?: string,
  ): Effect.fn.Return<Opened, unknown, Services> {
    const response = yield* HttpClientRequest.get(origin + '/api/orchestration/shell').pipe(
      HttpClientRequest.setUrlParams({ omitIdleSubagents: '1', omitOlderSettled: '1' }),
      HttpClientRequest.bearerToken(token),
      HttpClientRequest.setHeader('x-t3-orchestration-protocol', '2'),
      HttpClient.execute,
    );

    if (response.status === unauthorized || response.status === forbidden) {
      return { state: 'ended' };
    }

    if (response.status >= serverError) {
      return { state: 'stopped' };
    }

    const text = yield* response.text;
    const listed = Schema.decodeOption(Schema.fromJsonString(Listed))(text);

    if (response.status !== success || Option.isNone(listed)) {
      return { state: 'changed' };
    }

    const latest = latestIn(listed.value, computer);

    if (latest?.folder === undefined) {
      return { state: 'on', ...(latest && { opened: latest }) };
    }

    const { folder: listedFolder, at } = latest;
    const files = yield* FileSystem.FileSystem;
    // A review goes by the real path.
    const folder = yield* Effect.orElseSucceed(files.realPath(listedFolder), () => listedFolder);

    return { state: 'on', opened: { folder, at } };
  },
  (looking) =>
    looking.pipe(
      Effect.timeout(longestRequest),
      Effect.orElseSucceed((): Opened => ({ state: 'stopped' })),
    ),
);

/** Watches other computers, each at its own pace. */
const watchOthers = (pause: number) => {
  /** What was last found on each other computer, by its sign-in. */
  const watched = new Map<string, Watched>();

  const lookThere = Effect.fnUntraced(function* (
    known: Watched,
    { name, origin, token }: typeof Other.Type,
  ) {
    const began = yield* Clock.currentTimeMillis;
    const { state, opened } = yield* look(origin, token, name);
    const ended = yield* Clock.currentTimeMillis;
    const { opened: before } = known.found;

    known.until = ended + pause * pausesAfter(ended - began);

    if (state !== 'on') {
      known.found = { state, ...(before && { opened: before }) };

      return;
    }

    const openedAt = opened?.at ?? 0;
    const isFirst = known.openedAt === undefined;
    const last = known.openedAt ?? openedAt;

    if (isFirst || openedAt > last) {
      // Its clock can be wrong. The thread was opened between these two looks.
      const at = isFirst ? 0 : Math.min(Math.max(openedAt, known.began), ended);

      known.found = { state, opened: { ...opened, at } };
      known.openedAt = openedAt;
    } else {
      // The thread that was opened last can be gone, and the one before it is not new.
      const at = before?.at ?? 0;

      known.found = { state, opened: openedAt === last ? { ...opened, at } : { at } };
    }

    known.began = began;
  });

  /** Looks at another computer when it is time to, and waits a moment for what comes of it. */
  const watch = Effect.fnUntraced(function* (other: typeof Other.Type) {
    const now = yield* Clock.currentTimeMillis;

    const known: Watched = watched.get(other.token) ?? {
      found: { state: 'on' },
      openedAt: undefined,
      began: now,
      until: now,
      looking: undefined,
    };

    watched.set(other.token, known);

    if (known.looking === undefined && now >= known.until) {
      const looking = lookThere(known, other).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            known.looking = undefined;
          }),
        ),
      );

      known.looking = yield* Effect.forkDetach(looking);
    }

    if (known.looking) {
      yield* Effect.timeoutOption(Fiber.await(known.looking), longestWait);
    }

    return { name: other.name, ...known.found };
  });

  return {
    watch,
    /** The next look at each is the first one again. */
    startOver: () => {
      watched.clear();
    },
  };
};

export const openedThreads = (
  dataFolder: string,
  /** The shortest wait between two looks, in milliseconds. */
  pause: number,
): OpenedThreads => {
  const file: SavedFile<typeof Saved.Type> = {
    folder: dataFolder,
    name: 't3-follow.json',
    format: savedFormat(
      2,
      new Map<number, Schema.Decoder<typeof Saved.Type>>([
        [1, Version1],
        [2, Saved],
      ]),
    ),
    empty: {},
    turn: Semaphore.makeUnsafe(1),
    isSecret: true,
    words: {
      all: 'sign-ins to follow T3',
      one: 'sign-in to follow T3',
      many: 'sign-ins to follow T3',
      instead: 'does not follow T3',
    },
  };

  /** What was last found, which all windows share. */
  let known: { readonly key: string; readonly until: number; readonly found: Opened } | undefined;
  const looking = Semaphore.makeUnsafe(1);

  const lookAgain = Effect.fnUntraced(function* (origin: string, token: string) {
    const key = origin + ' ' + token;
    const began = yield* Clock.currentTimeMillis;

    if (known?.key === key && began < known.until) {
      return known.found;
    }

    const found = yield* look(origin, token);
    const ended = yield* Clock.currentTimeMillis;

    known = { key, until: ended + pause * pausesAfter(ended - began), found };

    return found;
  });

  const others = watchOthers(pause);

  const lookHere = Effect.fnUntraced(function* (
    token: string | undefined,
  ): Effect.fn.Return<Opened, never, Services> {
    if (token === undefined) {
      return { state: 'on' };
    }

    const server = yield* findServer;

    return server === undefined
      ? { state: 'stopped' }
      : yield* looking.withPermit(lookAgain(server, token));
  });

  return {
    find: Effect.gen(function* () {
      const {
        saved: { token, isOn, others: added = [] },
        problem,
      } = yield* readSaved(file);

      if (token === undefined && added.length === 0) {
        return { state: 'never', ...(problem !== undefined && { problem }) };
      }

      if (isOn !== true) {
        return { state: 'off' };
      }

      const [here, there] = yield* Effect.all(
        [lookHere(token), Effect.forEach(added, others.watch, { concurrency: 'unbounded' })],
        { concurrency: 'unbounded' },
      );

      const [opened] = [here, ...there]
        .flatMap((one) => (one.opened ? [one.opened] : []))
        .toSorted((one, other) => other.at - one.at);

      return {
        state: here.state,
        ...(opened && { opened }),
        ...(there.length > 0 && { others: there.map(({ name, state }) => ({ name, state })) }),
      };
    }),
    turn: Effect.fn('turnFollowing')(function* (isOn, code) {
      // The reader can have opened another thread while it was off.
      known = undefined;
      others.startOver();

      if (code === undefined) {
        return yield* changeSaved(file, (saved) => ({ ...saved, isOn }));
      }

      let asked: typeof Saved.Type = {};

      // A code works once, so find out first whether its sign-in can be saved.
      yield* changeSaved(file, (saved) => {
        asked = saved;

        return saved;
      });

      const server = yield* findServer;

      const computer = yield* findComputer(code, server);
      const origin = computer?.origin ?? server;

      if (origin === undefined) {
        return yield* new ReviewError({ message: 'T3 is not running on this computer.' });
      }

      const token = yield* signIn(origin, code);
      const isWanted = (saved: typeof Saved.Type) => saved.disconnects === asked.disconnects;
      let before: typeof Saved.Type = {};

      yield* changeSaved(file, (saved) => {
        before = saved;

        if (!isWanted(saved)) {
          return saved;
        }

        if (computer === undefined) {
          return { ...saved, token, isOn };
        }

        const kept = (saved.others ?? []).filter(({ id }) => id !== computer.id);

        return { ...saved, others: [...kept, { ...computer, token }], isOn };
      });

      return yield* isWanted(before) ? Effect.void : Effect.fail(stillThere);
    }),
    forget: Effect.gen(function* () {
      let isKnown = false;

      yield* changeSaved(file, (saved) => {
        isKnown = saved.token !== undefined || saved.others !== undefined;

        return { disconnects: (saved.disconnects ?? 0) + 1 };
      });

      return isKnown;
    }),
  };
};
