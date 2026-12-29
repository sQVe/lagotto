import { Effect, FileSystem, Option, Predicate, Schema } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';

import type { T3State, WorkState } from './work.ts';

interface Place {
  /** The folder on this computer, for a thread that works here. */
  readonly folder?: string;
  /** Where it works on another computer. A folder there means nothing here. */
  readonly elsewhere?: {
    readonly computer: string;
    /** The remote of the repository, such as `github.com/sqve/lagotto`. */
    readonly remote: string;
    readonly branch: string;
  };
}

/** What T3 does in one thread, and where. */
interface Thread {
  readonly state: WorkState;
  readonly title: string;
  /** When the reader opened it last, by the clock there. Zero stands for never. */
  readonly openedAt: number;
  readonly place: Place;
}

/** Where a thread works, and when the reader opened it. */
export type OpenedPlace = Place & { readonly at: number };

/** The T3 of a computer. */
export interface Source {
  readonly origin: string;
  readonly token: string;
  /** Another computer, by its name. */
  readonly computer?: string;
}

/** What goes on in the T3 of a computer. */
export interface Look {
  readonly state: T3State;
  readonly threads: readonly Thread[];
  /** The thread that the reader opened last, by the clock there. */
  readonly opened?: OpenedPlace;
}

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
      title: Schema.String,
      worktreePath: Schema.NullOr(Schema.String),
      branch: Schema.optional(Schema.NullOr(Schema.String)),
      status: Schema.String,
      /** What the agent asks the reader. It goes on meanwhile when that does not block it. */
      pendingRuntimeRequest: Schema.optional(
        Schema.NullOr(Schema.Struct({ blocking: Schema.optional(Schema.Boolean) })),
      ),
      lineage: Schema.optional(
        Schema.Struct({
          relationshipToParent: Schema.optional(Schema.NullOr(Schema.String)),
          sideChat: Schema.optional(Schema.Boolean),
          workflowStep: Schema.optional(Schema.Boolean),
        }),
      ),
      /** Set for a thread that an agent on another computer started. */
      delegatedFrom: Schema.optional(Schema.Unknown),
      settledOverride: Schema.optional(Schema.NullOr(Schema.String)),
      archivedAt: Schema.optional(Schema.Unknown),
      opens: Schema.optional(Schema.NullOr(Schema.Struct({ openedAt: Schema.Finite }))),
    }),
  ),
});

type ListedThread = (typeof Listed.Type)['threads'][number];

const longestRequest = '10 seconds';
const success = 200;
const serverError = 500;
const unauthorized = 401;
const forbidden = 403;

const working = new Set(['preparing', 'queued', 'starting', 'running', 'waiting']);

const stateOf = ({ status, pendingRuntimeRequest: asked }: ListedThread): WorkState => {
  const waitsForReader = !Predicate.isNullish(asked) && asked.blocking !== false;

  return working.has(status) && !waitsForReader ? 'works' : 'idle';
};

/** The reader is done with a settled thread, and T3 itself shows the others inside their parent. */
const isOpenWork = ({ lineage, delegatedFrom, settledOverride, archivedAt }: ListedThread) => {
  const isInside =
    lineage?.relationshipToParent === 'subagent' ||
    lineage?.sideChat === true ||
    lineage?.workflowStep === true;

  const isDone = settledOverride === 'settled' || !Predicate.isNullish(archivedAt);

  return !isInside && !isDone && Predicate.isNullish(delegatedFrom);
};

const placeIn = (
  { projects }: typeof Listed.Type,
  { branch, projectId, status, worktreePath }: ListedThread,
  computer: string | undefined,
): Place => {
  const project = projects.find(({ id }) => id === projectId);

  if (computer !== undefined) {
    const remote = project?.repositoryIdentity?.canonicalKey;

    return remote !== undefined && typeof branch === 'string'
      ? { elsewhere: { computer, remote, branch } }
      : {};
  }

  // It gets a worktree of its own soon, and must not be taken for one of the project until then.
  const isComing = worktreePath === null && status === 'preparing';
  const folder = worktreePath ?? (isComing ? undefined : project?.workspaceRoot);

  return folder === undefined ? {} : { folder };
};

const readList = Effect.fnUntraced(function* (
  text: string,
  computer: string | undefined,
): Effect.fn.Return<Look, Schema.SchemaError, FileSystem.FileSystem> {
  const files = yield* FileSystem.FileSystem;
  const listed = yield* Schema.decodeEffect(Schema.fromJsonString(Listed))(text);

  const placed = listed.threads.map((thread) => ({
    thread,
    place: placeIn(listed, thread, computer),
  }));

  const folders = new Set(placed.flatMap(({ place: { folder } }) => folder ?? []));

  // A review goes by the real path.
  const real = new Map(
    yield* Effect.forEach(
      folders,
      (folder) =>
        files.realPath(folder).pipe(
          Effect.orElseSucceed(() => folder),
          Effect.map((path) => [folder, path] as const),
        ),
      { concurrency: 'unbounded' },
    ),
  );

  const all = placed.map(({ thread, place }) => {
    const folder = place.folder === undefined ? undefined : real.get(place.folder);

    return { thread, place: folder === undefined ? place : { folder } };
  });

  const [opened] = all
    .flatMap(({ thread: { opens }, place }) => (opens ? [{ ...place, at: opens.openedAt }] : []))
    .toSorted((one, other) => other.at - one.at);

  return {
    state: 'on',
    threads: all
      .filter(({ thread }) => isOpenWork(thread))
      .map(({ thread, place }) => ({
        state: stateOf(thread),
        title: thread.title,
        openedAt: thread.opens?.openedAt ?? 0,
        place,
      })),
    ...(opened && { opened }),
  };
});

/** Reads the list that T3 has for its own apps. No tool for other programs says what is open. */
export const look: (
  source: Source,
) => Effect.Effect<Look, never, FileSystem.FileSystem | HttpClient.HttpClient> = Effect.fn(
  'lookAtT3',
)(
  function* ({ origin, token, computer }) {
    const response = yield* HttpClientRequest.get(origin + '/api/orchestration/shell').pipe(
      HttpClientRequest.setUrlParams({ omitIdleSubagents: '1', omitOlderSettled: '1' }),
      HttpClientRequest.bearerToken(token),
      HttpClientRequest.setHeader('x-t3-orchestration-protocol', '2'),
      HttpClient.execute,
    );

    if (response.status === unauthorized || response.status === forbidden) {
      return { state: 'ended', threads: [] } as const;
    }

    if (response.status >= serverError) {
      return { state: 'stopped', threads: [] } as const;
    }

    const text = yield* response.text;
    const found = yield* Effect.option(readList(text, computer));

    return response.status === success && Option.isSome(found)
      ? found.value
      : ({ state: 'changed', threads: [] } as const);
  },
  (looking) =>
    looking.pipe(
      Effect.timeout(longestRequest),
      Effect.orElseSucceed(() => ({ state: 'stopped', threads: [] }) as const),
    ),
);
