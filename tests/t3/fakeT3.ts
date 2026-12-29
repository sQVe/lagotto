import { hash } from 'node:crypto';
import { createServer } from 'node:http';

import { NodeHttpServer } from '@effect/platform-node';
import { Effect, FileSystem, Option, Schema } from 'effect';
import type { Scope } from 'effect';
import { HttpServerRequest, HttpServerResponse } from 'effect/http';
import { NetAddress } from 'effect/net';

import { threadsForApps, threadTools } from './fakeThreads.ts';
import type { FakeComputer } from './fakeThreads.ts';

export interface FakeT3 {
  readonly home: string;
  readonly origin: string;
  /** The sign-ins that work now. */
  readonly tokens: Set<string>;
  /** The codes that the reader made in T3, which each work once. */
  readonly codes: Set<string>;
  /** The sign-ins from a code that read what T3 has for its own apps. */
  readonly appTokens: Set<string>;
  /** What a sign-in from a code may do, or nothing when T3 does not say. */
  approves: string | undefined;
  /** Where it runs, with what goes on there. */
  computers: readonly FakeComputer[];
  /** The threads that were read, in that order. */
  readonly read: string[];
  /** Answers in place of T3 at a path. */
  readonly instead: Map<string, HttpServerResponse.HttpServerResponse>;
  /** What it waits for before it answers at a path, or about a tool, a computer or a thread. */
  readonly waits: Map<string, Effect.Effect<unknown>>;
  /** Forgets where the server is, as T3 does when it stops. */
  readonly stop: Effect.Effect<void>;
}

const Call = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Int),
    method: Schema.String,
    params: Schema.optionalKey(
      Schema.Struct({
        name: Schema.optionalKey(Schema.String),
        arguments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
      }),
    ),
  }),
);

const Decision = Schema.fromJsonString(
  Schema.Struct({
    authorization: Schema.Struct({
      client_id: Schema.Literal('lagotto'),
      redirect_uri: Schema.String,
      code_challenge: Schema.String,
      code_challenge_method: Schema.Literal('S256'),
    }),
    decision: Schema.TaggedStruct('pairing-code', {
      access: Schema.Literal('read-only'),
      code: Schema.String,
    }),
  }),
);

const decodeDecision = Schema.decodeOption(Decision);
const decodeCall = Schema.decodeOption(Call);

const notFound = HttpServerResponse.empty({ status: 404 });
const unauthorized = HttpServerResponse.empty({ status: 401 });
const badRequest = HttpServerResponse.empty({ status: 400 });

/** A server that signs Lagotto in and answers its questions as T3 does. */
export const startT3: Effect.Effect<FakeT3, never, FileSystem.FileSystem | Scope.Scope> =
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const home = yield* files.makeTempDirectoryScoped();
    const record = home + '/userdata/server-runtime.json';

    const waiting = new Map<
      string,
      { challenge: string; address: string; scope: string | undefined }
    >();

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
      appTokens: new Set(),
      approves: 'orchestration:read',
      computers: [{ name: 'desktop', projects: [], threads: [] }],
      read: [],
      instead: new Map(),
      waits: new Map(),
      stop: Effect.orDie(files.remove(record)),
    };

    const decide = (text: string) => {
      const asked = Option.getOrUndefined(decodeDecision(text));

      if (asked === undefined) {
        return badRequest;
      }

      if (!t3.codes.delete(asked.decision.code)) {
        return HttpServerResponse.jsonUnsafe(
          { _tag: 'AuthMcpApprovalError', message: 'That pairing code is unknown.' },
          { status: 400 },
        );
      }

      const { redirect_uri: address, code_challenge: challenge } = asked.authorization;
      const back = new URL(address);
      const code = 'code-' + waiting.size;

      waiting.set(code, { challenge, address, scope: t3.approves });
      back.searchParams.set('code', code);

      return HttpServerResponse.jsonUnsafe({ redirectTo: back.href });
    };

    const exchange = (asked: URLSearchParams) => {
      const code = asked.get('code') ?? '';
      const found = waiting.get(code);
      const challenge = hash('sha256', asked.get('code_verifier') ?? '', 'base64url');

      if (found?.challenge !== challenge || found.address !== asked.get('redirect_uri')) {
        return badRequest;
      }

      const token = 'token-' + code;

      t3.tokens.add(token);

      return HttpServerResponse.jsonUnsafe({
        access_token: token,
        token_type: 'Bearer',
        scope: found.scope,
      });
    };

    const exchangeCode = (asked: URLSearchParams) => {
      const code = asked.get('subject_token') ?? '';

      if (!t3.codes.delete(code)) {
        return HttpServerResponse.jsonUnsafe({ code: 'auth_invalid' }, { status: 401 });
      }

      const token = 'app-' + code;

      t3.appTokens.add(token);

      return HttpServerResponse.jsonUnsafe({ access_token: token, scope: asked.get('scope') });
    };

    const answerApp = (token: string, protocol: string | undefined) =>
      t3.appTokens.has(token) && protocol === '2' && t3.computers[0]
        ? HttpServerResponse.jsonUnsafe(threadsForApps(t3.computers[0]))
        : unauthorized;

    const answerCall = (text: string, token: string) => {
      const call = Option.getOrUndefined(decodeCall(text));

      if (!t3.tokens.has(token)) {
        return unauthorized;
      }

      if (call?.id === undefined) {
        return HttpServerResponse.empty({ status: 202 });
      }

      const { id, params } = call;
      const tools = new Map(threadTools(t3.computers, (thread) => t3.read.push(thread)));
      const structuredContent = tools.get(params?.name ?? '')?.(params?.arguments ?? {});
      const isError = structuredContent === undefined;
      const result = call.method === 'initialize' ? {} : { structuredContent, isError };

      // T3 answers as a stream too.
      return HttpServerResponse.text(
        'event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n\n',
        { contentType: 'text/event-stream' },
      );
    };

    const answer = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const { pathname } = new URL(request.url, origin);
      const text = request.method === 'POST' ? yield* Effect.orDie(request.text) : '';

      const { name, arguments: args } = Option.getOrUndefined(decodeCall(text))?.params ?? {};

      for (const about of [pathname, name, args?.['environmentId'], args?.['threadId']]) {
        yield* t3.waits.get(String(about)) ?? Effect.void;
      }

      const token = (request.headers['authorization'] ?? '').slice('Bearer '.length);

      const answers: Record<string, () => HttpServerResponse.HttpServerResponse> = {
        '/.well-known/oauth-authorization-server': () =>
          HttpServerResponse.jsonUnsafe({
            authorization_endpoint: origin + '/authorize',
            token_endpoint: origin + '/token',
            registration_endpoint: origin + '/register',
            revocation_endpoint: origin + '/revoke',
          }),
        '/.well-known/t3/environment': () =>
          HttpServerResponse.jsonUnsafe({ environmentId: origin, label: t3.computers[0]?.name }),
        '/register': () => HttpServerResponse.jsonUnsafe({ client_id: 'lagotto' }),
        '/oauth/mcp/decision': () => decide(text),
        '/token': () => exchange(new URLSearchParams(text)),
        '/revoke': () => {
          t3.tokens.delete(new URLSearchParams(text).get('token') ?? '');

          return HttpServerResponse.empty();
        },
        '/mcp': () => answerCall(text, token),
        '/oauth/token': () => exchangeCode(new URLSearchParams(text)),
        '/api/orchestration/shell': () =>
          answerApp(token, request.headers['x-t3-orchestration-protocol']),
      };

      return t3.instead.get(pathname) ?? answers[pathname]?.() ?? notFound;
    });

    yield* server.serve(answer);
    yield* files.makeDirectory(home + '/userdata');
    yield* files.writeFileString(record, JSON.stringify({ origin, connectTunnel: null }));

    return t3;
  }).pipe(Effect.orDie);
