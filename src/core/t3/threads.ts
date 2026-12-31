import { basename, join, resolve } from 'node:path';

import { Clock, Effect, Fiber, FileSystem, Option, Predicate, Schema } from 'effect';

import type { Ask, Failure } from './mcp.ts';
import type { WorkState } from './work.ts';

interface Place {
  /** The folder on this computer, for a thread that works here. */
  readonly folder?: string;
  /** The project on this computer, by the id that T3 gives it. */
  readonly project?: string;
  /** Where it works on another computer. A folder there means nothing here. */
  readonly elsewhere?: {
    readonly computer: string;
    /** The remote of the repository, such as `github.com/sqve/lagotto`. */
    readonly remote: string;
    readonly branch: string;
  };
}

/** What T3 does in one thread, and where. */
export interface Thread {
  readonly state: WorkState;
  readonly title: string;
  readonly place: Place;
}

/** A repository on this computer that T3 has as a project. */
export interface Project {
  readonly id: string;
  readonly name: string;
  readonly folder: string;
  /** The Git folder that its worktrees share. */
  readonly repository: string;
  readonly remote: string | undefined;
}

/** What goes on in T3. The thread whose state changed last comes first. */
interface Followed {
  readonly threads: readonly Thread[];
  /** The other computers that answer, by name. */
  readonly computers: readonly string[];
  readonly projects: readonly Project[];
}

/** One that is linked in T3. */
interface Computer {
  readonly id: string;
  readonly name: string;
}

/** What was last found on a computer. */
interface Known {
  readonly computer: Computer | undefined;
  threads: readonly (typeof Listed.Type)[];
  readonly places: Map<string, Place>;
  /** What each thread does, and since when, in milliseconds by the clock here. */
  states: ReadonlyMap<
    string,
    { readonly state: WorkState; readonly run: string | undefined; readonly since: number }
  >;
  /** The new threads, and those that changed status. One can go to another branch as it works. */
  readonly unread: Set<string>;
  /** When the last look began, and when the last one that worked did, in milliseconds. */
  asked: number;
  found: number;
  failure: Failure | undefined;
  looking: Fiber.Fiber<void> | undefined;
  reading: Fiber.Fiber<void> | undefined;
}

const nextCursor = Schema.optional(Schema.NullOr(Schema.Int));

const Links = Schema.Struct({
  links: Schema.Array(
    Schema.Struct({ environmentId: Schema.String, label: Schema.String, status: Schema.String }),
  ),
});

const ListedProject = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  workspaceRoot: Schema.String,
  repositoryIdentity: Schema.optional(
    Schema.NullOr(Schema.Struct({ canonicalKey: Schema.String })),
  ),
});

const Projects = Schema.Struct({ projects: Schema.Array(ListedProject), nextCursor });

const Listed = Schema.Struct({
  threadId: Schema.String,
  title: Schema.String,
  updatedAt: Schema.String,
  projectId: Schema.String,
  status: Schema.String,
  waitingForInput: Schema.optional(Schema.NullOr(Schema.Boolean)),
  latestRunId: Schema.optional(Schema.NullOr(Schema.String)),
  relationshipToParent: Schema.optional(Schema.NullOr(Schema.String)),
  /** Set for a thread that an agent on another computer started. */
  delegatedFrom: Schema.optional(Schema.Unknown),
});

const Threads = Schema.Struct({ threads: Schema.Array(Listed), nextCursor });

const Opened = Schema.Struct({
  thread: Schema.Struct({
    branch: Schema.NullOr(Schema.String),
    worktreePath: Schema.NullOr(Schema.String),
  }),
});

const pageSize = 100;
/** Computers are linked, and projects change, much less often than threads do. */
const minute = 60_000;
/** A computer that has not answered for this long has no states any more. */
const longestSilence = 15_000;
/** Most answers come well within this. A slow computer must not hold up the others for longer. */
const longestWait = '1 second';

const working = new Set(['preparing', 'queued', 'starting', 'running', 'waiting']);

const stateOf = ({ status, waitingForInput }: typeof Listed.Type): WorkState => {
  return working.has(status) && waitingForInput !== true ? 'works' : 'idle';
};

/** Another agent waits for the answer of such a thread. Reading it would tell T3 that it arrived. */
const isDelegated = ({ relationshipToParent, delegatedFrom }: typeof Listed.Type) =>
  relationshipToParent === 'subagent' || !Predicate.isNullish(delegatedFrom);

/** Reads a list to its end, which T3 gives in pages. */
const readPages = Effect.fnUntraced(function* <A>(
  read: (cursor: {
    readonly cursor?: number;
  }) => Effect.Effect<
    { readonly items: readonly A[]; readonly next: number | null | undefined },
    Failure
  >,
) {
  const all: A[] = [];
  let cursor = {};

  for (;;) {
    const { items, next } = yield* read(cursor);

    all.push(...items);

    if (typeof next !== 'number') {
      return all;
    }

    cursor = { cursor: next };
  }
});

const nothingKnown = (computer?: Computer): Known => ({
  computer,
  threads: [],
  places: new Map(),
  states: new Map(),
  unread: new Set(),
  asked: -Infinity,
  found: -Infinity,
  failure: undefined,
  looking: undefined,
  reading: undefined,
});

const inEnvironment = (computer: Computer | undefined) =>
  computer === undefined ? {} : { environmentId: computer.id };

/** Lists the threads of a computer, and where they work. */
const threadsOf = ({ threads, places, states }: Known) =>
  threads.flatMap(({ threadId, title }) => {
    const place = places.get(threadId);
    const known = states.get(threadId);

    return place && known ? [{ state: known.state, since: known.since, title, place }] : [];
  });

/**
 * Finds since when each thread does what it does, or last did something. The clocks of two computers can differ, so a change
 * counts from when Lagotto saw it. One from before that has only the time that T3 gives.
 */
const statesOf = (
  threads: readonly (typeof Listed.Type)[],
  { states, found }: Known,
  now: number,
): Known['states'] => {
  const wasLooking = now - found < longestSilence;

  return new Map(
    threads.map((thread) => {
      const state = stateOf(thread);
      const before = states.get(thread.threadId);
      const since = wasLooking ? now : Math.min(now, Date.parse(thread.updatedAt));

      const run = thread.latestRunId ?? undefined;
      // An agent can start and stop between two looks.
      const isSame = before?.state === state && before.run === run;

      return [thread.threadId, isSame ? before : { state, run, since }];
    }),
  );
};

/**
 * Follows what the threads of T3 do, on this computer and on those that are linked to it. Each
 * computer is asked at its own pace, however often somebody wants to know.
 */
export const followThreads = (
  ask: Ask,
  /** How long to wait between two looks at a computer, in milliseconds. */
  pause: number,
): Effect.Effect<Followed, Failure, FileSystem.FileSystem> => {
  const here = nothingKnown();
  let others: readonly Known[] = [];
  let linked = -Infinity;
  let linking: Fiber.Fiber<void> | undefined;
  let own: readonly Project[] = [];
  let ownAsked = -Infinity;
  let listing: Fiber.Fiber<void> | undefined;

  const readProjects = Effect.fnUntraced(function* (computer: Computer | undefined) {
    const projects = yield* readPages((cursor) =>
      ask('t3_project_list', Projects, {
        limit: pageSize,
        ...cursor,
        ...inEnvironment(computer),
      }).pipe(Effect.map((page) => ({ items: page.projects, next: page.nextCursor }))),
    );

    return new Map(projects.map((project) => [project.id, project]));
  });

  const findPlace = Effect.fnUntraced(function* (
    { threadId }: typeof Listed.Type,
    project: typeof ListedProject.Type | undefined,
    computer: Computer | undefined,
  ): Effect.fn.Return<Place, Failure, FileSystem.FileSystem> {
    const files = yield* FileSystem.FileSystem;

    const { thread } = yield* ask('t3_thread_read', Opened, {
      threadId,
      limit: 1,
      maxCharsPerItem: 1,
      ...inEnvironment(computer),
    });

    if (computer === undefined) {
      const folder = thread.worktreePath ?? project?.workspaceRoot;

      // A review goes by the real path.
      return folder === undefined
        ? {}
        : {
            folder: yield* Effect.orElseSucceed(files.realPath(folder), () => folder),
            ...(project && { project: project.id }),
          };
    }

    const remote = project?.repositoryIdentity?.canonicalKey;

    return remote === undefined || thread.branch === null
      ? {}
      : { elsewhere: { computer: computer.name, remote, branch: thread.branch } };
  });

  const readPlaces = Effect.fnUntraced(function* ({ computer, threads, places, unread }: Known) {
    const projects = yield* readProjects(computer);

    const readPlace = Effect.fnUntraced(function* (thread: typeof Listed.Type) {
      const { threadId, projectId } = thread;

      // A change while it is read counts again.
      unread.delete(threadId);

      const found = yield* Effect.option(findPlace(thread, projects.get(projectId), computer));

      if (Option.isSome(found)) {
        places.set(threadId, found.value);
      } else {
        // It can be deleted since the list was made. If not, the next look tries again.
        unread.add(threadId);
      }
    });

    yield* Effect.forEach(
      threads.filter(({ threadId }) => unread.has(threadId)),
      readPlace,
      // T3 reads no more than two threads at once.
      { concurrency: 2, discard: true },
    );
  });

  /** There can be hundreds of threads at first, so the next looks do not wait for their places. */
  const startReading = Effect.fnUntraced(function* (known: Known) {
    if (known.reading === undefined && known.unread.size > 0) {
      const reading = Effect.ignore(readPlaces(known)).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            known.reading = undefined;
          }),
        ),
      );

      known.reading = yield* Effect.forkDetach(reading);
    }
  });

  const look = Effect.fnUntraced(function* (known: Known) {
    const listed = yield* readPages((cursor) =>
      ask('t3_thread_list', Threads, {
        allProjects: true,
        settled: false,
        limit: pageSize,
        ...cursor,
        ...inEnvironment(known.computer),
      }).pipe(Effect.map((page) => ({ items: page.threads, next: page.nextCursor }))),
    );

    const before = new Map(known.threads.map((thread) => [thread.threadId, thread]));

    known.threads = listed.filter((thread) => !isDelegated(thread));

    known.threads
      .filter(({ threadId, status, latestRunId }) => {
        const last = before.get(threadId);

        return last?.status !== status || last.latestRunId !== latestRunId;
      })
      .forEach(({ threadId }) => known.unread.add(threadId));

    const now = yield* Clock.currentTimeMillis;

    known.states = statesOf(known.threads, known, now);

    const ids = new Set(known.threads.map(({ threadId }) => threadId));

    // A read that failed can have put back one that is gone by now.
    [...known.places.keys(), ...known.unread]
      .filter((id) => !ids.has(id))
      .forEach((id) => {
        known.places.delete(id);
        known.unread.delete(id);
      });

    yield* startReading(known);
    known.found = now;
    known.failure = undefined;

    // Most often there is nothing to read, or one thread that changed.
    if (known.reading) {
      yield* Effect.timeoutOption(Fiber.await(known.reading), longestWait);
    }
  });

  /** Looks at a computer when it is time to, and waits a moment for what comes of it. */
  const follow = Effect.fnUntraced(function* (known: Known) {
    const now = yield* Clock.currentTimeMillis;

    if (known.looking === undefined && now - known.asked >= pause) {
      known.asked = now;

      const looking = look(known).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            known.failure = error;
          }),
        ),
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
  });

  /** T3 can have links turned off. This computer has its states all the same. */
  const findOthers = Effect.fnUntraced(function* () {
    const { links } = yield* ask('t3_environment_links', Links);
    const before = new Map(others.map((known) => [known.computer?.id, known]));

    others = links
      .filter(({ status }) => status === 'reachable')
      .map(({ environmentId: id, label: name }) => before.get(id) ?? nothingKnown({ id, name }));
  }, Effect.ignore);

  const followOthers = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    if (now - linked >= minute) {
      linked = now;
      linking = yield* Effect.forkDetach(findOthers());
    }

    if (linking) {
      yield* Effect.timeoutOption(Fiber.await(linking), longestWait);
    }

    yield* Effect.forEach(others, follow, { concurrency: 'unbounded', discard: true });
  });

  /** Finds the Git folder that a worktree shares with others. Git itself must not run in it yet. */
  const readRepository = Effect.fnUntraced(function* (folder: string) {
    const files = yield* FileSystem.FileSystem;
    const place = join(folder, '.git');
    const { type } = yield* files.stat(place);

    if (type === 'Directory') {
      return yield* files.realPath(place);
    }

    const [, gitFolder] = /^gitdir: (.+)/.exec(yield* files.readFileString(place)) ?? [];
    const git = resolve(folder, yield* Effect.fromNullishOr(gitFolder));

    // A submodule has no such file, and neither has the only worktree of a bare folder.
    const shared = yield* Effect.orElseSucceed(
      files.readFileString(join(git, 'commondir')),
      () => '',
    );

    return yield* files.realPath(resolve(git, shared.trim()));
  });

  /** Lists what is a repository here. T3 also has projects without one. */
  const listOwn = Effect.fnUntraced(function* () {
    const files = yield* FileSystem.FileSystem;
    const all = yield* readProjects(undefined);

    const found = yield* Effect.forEach(
      all.values(),
      Effect.fnUntraced(
        function* ({ id, title, workspaceRoot, repositoryIdentity }) {
          const folder = yield* files.realPath(workspaceRoot);
          const repository = yield* readRepository(folder);
          const remote = repositoryIdentity?.canonicalKey;

          return [{ id, name: title ?? basename(folder), folder, repository, remote }];
        },
        Effect.orElseSucceed(() => []),
      ),
      { concurrency: 'unbounded' },
    );

    own = found.flat();
  }, Effect.ignore);

  const followOwn = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    if (now - ownAsked >= minute) {
      ownAsked = now;
      listing = yield* Effect.forkDetach(listOwn());
    }

    if (listing) {
      yield* Effect.timeoutOption(Fiber.await(listing), longestWait);
    }
  });

  return Effect.gen(function* () {
    yield* Effect.all([follow(here), followOthers, followOwn], { concurrency: 'unbounded' });

    if (here.failure) {
      return yield* here.failure;
    }

    const now = yield* Clock.currentTimeMillis;
    const answering = others.filter(({ found }) => now - found < longestSilence);

    return {
      threads: [here, ...answering]
        .flatMap(threadsOf)
        .toSorted((one, other) => other.since - one.since),
      computers: answering.flatMap(({ computer }) => computer?.name ?? []),
      projects: own,
    };
  });
};
