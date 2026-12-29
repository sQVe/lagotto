import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

import { NodeHttpServer } from '@effect/platform-node';
import { Effect, FileSystem } from 'effect';
import type { Scope } from 'effect';
import { HttpServerRequest, HttpServerResponse } from 'effect/http';
import { NetAddress } from 'effect/net';

export interface FakeThread {
  readonly project: string;
  readonly title?: string;
  readonly status: string;
  readonly branch: string | null;
  readonly folder?: string;
  /** Whether the agent asks the reader something, and waits for the answer. */
  readonly asks?: 'waits' | 'goes on';
  readonly lineage?: object;
  readonly delegatedFrom?: object;
  readonly settled?: boolean;
  readonly archived?: boolean;
  /** When the reader last opened it. */
  readonly openedAt?: number;
}

export interface FakeComputer {
  readonly name: string;
  readonly projects: readonly {
    readonly id: string;
    readonly folder: string;
    readonly remote?: string;
  }[];
  readonly threads: readonly FakeThread[];
}

export interface FakeT3 {
  readonly home: string;
  readonly origin: string;
  /** The sign-ins that work now. */
  readonly tokens: Set<string>;
  /** The codes that the reader made in T3, which each work once. */
  readonly codes: Set<string>;
  /** The addresses that codes were sent to. */
  readonly tookAt: (string | undefined)[];
  /** What a sign-in from a code may do, or nothing to give what Lagotto asks for. */
  approves: string | undefined;
  /** Where it runs, with what goes on there. */
  computer: FakeComputer;
  /** Answers in place of T3 at a path. */
  readonly instead: Map<string, HttpServerResponse.HttpServerResponse>;
  /** What it waits for before it answers at a path. */
  readonly waits: Map<string, Effect.Effect<unknown>>;
  /** Links it to another computer, at an address that need not be right. */
  readonly link: (other: FakeT3, address?: string) => void;
  /** Forgets where the server is, as T3 does when it stops. */
  readonly stop: Effect.Effect<void>;
}

/** Lists the threads as T3 does for its own apps. */
const listThreads = ({ projects, threads }: FakeComputer) => ({
  schemaVersion: 2,
  projects: projects.map(({ id, folder, remote }) => ({
    id,
    workspaceRoot: folder,
    repositoryIdentity: remote === undefined ? null : { canonicalKey: remote },
  })),
  threads: threads.map(
    ({ project, title = 'Topic', status, branch, folder, openedAt, asks, ...others }, index) => ({
      id: 'thread-' + index,
      projectId: project,
      title,
      status,
      branch,
      worktreePath: folder ?? null,
      pendingRuntimeRequest: asks === undefined ? null : { blocking: asks === 'waits' },
      lineage: { parentThreadId: null, relationshipToParent: null, ...others.lineage },
      delegatedFrom: others.delegatedFrom,
      settledOverride: others.settled === true ? 'settled' : null,
      archivedAt: others.archived === true ? '2026-01-01T00:00:00.000Z' : null,
      opens: openedAt === undefined ? null : { openedAt, score: 1, picks: [] },
    }),
  ),
});

const notFound = HttpServerResponse.empty({ status: 404 });
const unauthorized = HttpServerResponse.empty({ status: 401 });

/** A server that signs Lagotto in and answers its questions as T3 does. */
export const startT3: Effect.Effect<FakeT3, never, FileSystem.FileSystem | Scope.Scope> =
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const home = yield* files.makeTempDirectoryScoped();
    const record = home + '/userdata/server-runtime.json';

    const server = yield* NodeHttpServer.make(() => createServer(), { host: '127.0.0.1', port: 0 });

    if (!NetAddress.isInetAddress(server.address)) {
      return yield* Effect.die('Missing address');
    }

    const origin = 'http://127.0.0.1:' + server.address.port;

    const t3: FakeT3 = {
      home,
      origin,
      tokens: new Set(),
      codes: new Set(),
      tookAt: [],
      approves: undefined,
      computer: { name: 'desktop', projects: [], threads: [] },
      instead: new Map(),
      waits: new Map(),
      link: (other, address = other.origin) => {
        const database = new DatabaseSync(home + '/userdata/statev2.sqlite');

        database.exec(
          'CREATE TABLE IF NOT EXISTS peer_environment_links (environment_id TEXT PRIMARY KEY, label TEXT NOT NULL, urls_json TEXT NOT NULL)',
        );

        database
          .prepare('INSERT INTO peer_environment_links VALUES (?, ?, ?)')
          .run(other.origin, other.computer.name, JSON.stringify([address]));

        database.close();
      },
      stop: Effect.orDie(files.remove(record)),
    };

    const exchangeCode = (asked: URLSearchParams) => {
      const code = asked.get('subject_token') ?? '';

      if (!t3.codes.delete(code)) {
        return HttpServerResponse.jsonUnsafe({ code: 'auth_invalid' }, { status: 401 });
      }

      const token = 'token-' + code;

      t3.tokens.add(token);

      return HttpServerResponse.jsonUnsafe({
        access_token: token,
        scope: t3.approves ?? asked.get('scope'),
      });
    };

    const answerList = (token: string, protocol: string | undefined) =>
      t3.tokens.has(token) && protocol === '2'
        ? HttpServerResponse.jsonUnsafe(listThreads(t3.computer))
        : unauthorized;

    const answer = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const { pathname } = new URL(request.url, origin);
      const text = request.method === 'POST' ? yield* Effect.orDie(request.text) : '';

      yield* t3.waits.get(pathname) ?? Effect.void;

      const token = (request.headers['authorization'] ?? '').slice('Bearer '.length);

      const answers: Record<string, () => HttpServerResponse.HttpServerResponse> = {
        '/.well-known/t3/environment': () =>
          HttpServerResponse.jsonUnsafe({ environmentId: origin, label: t3.computer.name }),
        '/oauth/token': () => {
          t3.tookAt.push(request.headers['host']);

          return exchangeCode(new URLSearchParams(text));
        },
        '/api/orchestration/shell': () =>
          answerList(token, request.headers['x-t3-orchestration-protocol']),
      };

      return t3.instead.get(pathname) ?? answers[pathname]?.() ?? notFound;
    });

    yield* server.serve(answer);
    yield* files.makeDirectory(home + '/userdata');
    yield* files.writeFileString(record, JSON.stringify({ origin, connectTunnel: null }));

    return t3;
  }).pipe(Effect.orDie);
