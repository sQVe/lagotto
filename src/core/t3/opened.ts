import { Clock, Effect, FileSystem, Option, Schema, Semaphore } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';

import { ReviewError } from '../review.ts';
import { savedFormat } from '../savedFile/format.ts';
import { changeSaved, readSaved } from '../savedFile/savedFile.ts';
import type { SavedFile } from '../savedFile/savedFile.ts';
import { findServer } from './server.ts';
import { cannotReach, codeIn, readsOnly, refusedCode } from './signIn.ts';
import type { FollowState, OpenedThread } from './work.ts';

type Services = FileSystem.FileSystem | HttpClient.HttpClient;

interface Opened {
  readonly state: FollowState;
  /** Why the saved sign-in does not count. */
  readonly problem?: string;
  /** The thread that the reader opened last. */
  readonly opened?: OpenedThread;
}

/** Finds the thread that the reader has open in T3. */
export interface OpenedThreads {
  readonly find: Effect.Effect<Opened, never, Services>;
  /** Turns it on or off. The first time takes a code from T3. */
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
    'Disconnected. T3 still lists a sign-in for “Lagotto” under Settings, Sharing & access. Revoke it there, or it ends by itself within 30 days.',
});

const Saved = Schema.Struct({
  token: Schema.optionalKey(Schema.String),
  isOn: Schema.optionalKey(Schema.Boolean),
  /** How often the reader disconnected, after which a code from before does not count. */
  disconnects: Schema.optionalKey(Schema.Int),
});

const Token = Schema.Struct({ access_token: Schema.String, scope: Schema.String });

const Listed = Schema.Struct({
  projects: Schema.Array(Schema.Struct({ id: Schema.String, workspaceRoot: Schema.String })),
  threads: Schema.Array(
    Schema.Struct({
      projectId: Schema.String,
      worktreePath: Schema.NullOr(Schema.String),
      status: Schema.String,
      opens: Schema.optional(Schema.NullOr(Schema.Struct({ openedAt: Schema.Finite }))),
    }),
  ),
});

const longestRequest = '10 seconds';
/** A look that takes longer is followed by a longer pause, so that T3 has little to do. */
const usualLook = 100;
const mostPauses = 2;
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

const latestIn = ({ projects, threads }: typeof Listed.Type): OpenedThread | undefined => {
  const [latest] = threads
    .flatMap((thread) => (thread.opens ? [{ ...thread, at: thread.opens.openedAt }] : []))
    .toSorted((one, other) => other.at - one.at);

  if (latest === undefined) {
    return undefined;
  }

  const { at, projectId, status, worktreePath } = latest;
  // It gets a worktree of its own soon, and must not be taken for one of the project until then.
  const isComing = worktreePath === null && status === 'preparing';
  const root = isComing ? undefined : projects.find(({ id }) => id === projectId)?.workspaceRoot;
  const folder = worktreePath ?? root;

  return folder === undefined ? { at } : { folder, at };
};

/** Reads the list that T3 has for its own apps. No tool for other programs says what is open. */
const look = Effect.fn('lookAtOpened')(
  function* (origin: string, token: string): Effect.fn.Return<Opened, unknown, Services> {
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

    const latest = latestIn(listed.value);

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

export const openedThreads = (
  dataFolder: string,
  /** The shortest wait between two looks, in milliseconds. */
  pause: number,
): OpenedThreads => {
  const file: SavedFile<typeof Saved.Type> = {
    folder: dataFolder,
    name: 't3-follow.json',
    format: savedFormat(1, new Map([[1, Saved]])),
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
    const pauses = Math.min(Math.max((ended - began) / usualLook, 1), mostPauses);

    known = { key, until: ended + pause * pauses, found };

    return found;
  });

  return {
    find: Effect.gen(function* () {
      const {
        saved: { token, isOn },
        problem,
      } = yield* readSaved(file);

      if (token === undefined) {
        return { state: 'never', ...(problem !== undefined && { problem }) };
      }

      if (isOn !== true) {
        return { state: 'off' };
      }

      const server = yield* findServer;

      return server === undefined
        ? { state: 'stopped' }
        : yield* looking.withPermit(lookAgain(server, token));
    }),
    turn: Effect.fn('turnFollowing')(function* (isOn, code) {
      // The reader can have opened another thread while it was off.
      known = undefined;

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

      if (server === undefined) {
        return yield* new ReviewError({ message: 'T3 is not running on this computer.' });
      }

      const token = yield* signIn(server, code);
      const isWanted = (saved: typeof Saved.Type) => saved.disconnects === asked.disconnects;
      let before: typeof Saved.Type = {};

      yield* changeSaved(file, (saved) => {
        before = saved;

        return isWanted(saved) ? { ...saved, token, isOn } : saved;
      });

      return yield* isWanted(before) ? Effect.void : Effect.fail(stillThere);
    }),
    forget: Effect.gen(function* () {
      let isKnown = false;

      yield* changeSaved(file, (saved) => {
        isKnown = saved.token !== undefined;

        return { disconnects: (saved.disconnects ?? 0) + 1 };
      });

      return isKnown;
    }),
  };
};
