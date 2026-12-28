import { randomUUID } from 'node:crypto';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { ConfigProvider, Deferred, Effect, Fiber, FileSystem, Layer, Schedule } from 'effect';
import { FetchHttpClient, HttpServerResponse } from 'effect/http';
import { expect } from 'vitest';

import { makeT3 } from '../../src/core/t3/t3.ts';
import type { T3 } from '../../src/core/t3/t3.ts';
import { startT3 } from './fakeT3.ts';

const platform = Layer.merge(NodeServices.layer, FetchHttpClient.layer);
const code = 'READ-1';
const allOf = 0o777;
const onlyOwner = 0o600;

const cannotForget =
  'T3 could not end a sign-in that Lagotto no longer has. It ends by itself within 30 days.';

const start = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const server = yield* startT3;
  const data = yield* files.makeTempDirectoryScoped();

  const make = makeT3(data).pipe(
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ T3CODE_HOME: server.home }))),
  );

  /** Makes a code in T3 and gives it to Lagotto. */
  const connect = (t3: T3) =>
    Effect.suspend(() => {
      const made = randomUUID();

      server.codes.add(made);

      return t3.connect(made);
    });

  return { server, data, files, make, connect, t3: yield* make };
});

it.live.each([
  ['a code', code],
  ['a link', ' https://t3.example/pair#token=' + code + ' '],
] as const)(
  'connects after the reader pastes %s, and stays connected after a restart',
  ([, pasted]) =>
    Effect.gen(function* () {
      const { t3, make, data, files, server } = yield* start;

      server.codes.add(code);
      expect(yield* t3.find).toEqual({ state: 'off' });
      yield* t3.connect(pasted);
      expect(yield* t3.find).toEqual({ state: 'on' });
      expect(yield* (yield* make).find).toEqual({ state: 'on' });

      const { mode } = yield* files.stat(data + '/t3.json');

      expect(mode & allOf).toBe(onlyOwner);
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('gives the sign-in back when the reader disconnects or connects again', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;

    yield* connect(t3);
    const [first] = server.tokens;

    yield* connect(t3);
    expect(server.tokens.size).toBe(1);
    expect(server.tokens).not.toContain(first);

    yield* t3.disconnect;
    expect(server.tokens.size).toBe(0);
    expect(yield* t3.find).toEqual({ state: 'off' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when T3 does not take a code', () =>
  Effect.gen(function* () {
    const { t3 } = yield* start;
    const { message } = yield* Effect.flip(t3.connect(code));

    expect(message).toContain('Each one works once');
    expect(yield* t3.find).toEqual({ state: 'off' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([
  HttpServerResponse.empty({ status: 404 }),
  HttpServerResponse.jsonUnsafe({ redirectTo: 'elsewhere' }),
  HttpServerResponse.jsonUnsafe({ redirectTo: 'http://127.0.0.1:9/?error=access_denied' }),
])('says when T3 answers a code in another way', (answer) =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;

    server.instead.set('/oauth/mcp/decision', answer);
    expect((yield* Effect.flip(connect(t3))).message).toContain('does not know');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each(['orchestration:read orchestration:operate', undefined])(
  'refuses a sign-in that may do “%s”',
  (scope) =>
    Effect.gen(function* () {
      const { t3, server, connect } = yield* start;

      server.approves = scope;

      const { message } = yield* Effect.flip(connect(t3));

      expect(message).toContain('can only read');
      expect(server.tokens.size).toBe(0);
      expect(yield* t3.find).toEqual({ state: 'off' });
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when the sign-in is over, and when T3 does not run', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;

    yield* connect(t3);
    server.tokens.clear();
    expect(yield* t3.find).toEqual({ state: 'ended' });

    yield* server.stop;
    expect(yield* t3.find).toEqual({ state: 'stopped' });
    expect(yield* Effect.flip(t3.disconnect)).toMatchObject({ message: cannotForget });
    expect(yield* t3.find).toEqual({ state: 'missing' });

    const { message } = yield* Effect.flip(connect(t3));

    expect(message).toBe('T3 is not running on this computer.');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps one sign-in when two windows connect at the same time', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;

    yield* Effect.all([connect(t3), connect(t3)], { concurrency: 'unbounded' });
    expect(server.tokens.size).toBe(1);
    expect(yield* t3.find).toEqual({ state: 'on' });

    yield* t3.disconnect;
    expect(server.tokens.size).toBe(0);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('stays apart when another Lagotto connects and disconnects before T3 takes the code', () =>
  Effect.gen(function* () {
    const { t3: other, make, server, connect } = yield* start;
    const t3 = yield* make;
    const isAsked = yield* Deferred.make<true>();
    const answers = yield* Deferred.make<true>();

    server.waits.set(
      '/token',
      Effect.andThen(Deferred.succeed(isAsked, true), Deferred.await(answers)),
    );

    const connecting = yield* Effect.forkChild(Effect.flip(connect(t3)));

    yield* Deferred.await(isAsked);
    server.waits.clear();
    yield* connect(other);
    yield* other.disconnect;
    yield* Deferred.succeed(answers, true);

    expect(yield* Fiber.join(connecting)).toMatchObject({
      message: 'You disconnected T3 meanwhile.',
    });

    expect(server.tokens.size).toBe(0);
    expect(yield* t3.find).toEqual({ state: 'off' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('stays apart when the answer to a code from before a disconnect comes late', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;
    const isAsked = yield* Deferred.make<true>();
    const answers = yield* Deferred.make<true>();

    server.waits.set(
      '/token',
      Effect.andThen(Deferred.succeed(isAsked, true), Deferred.await(answers)),
    );

    const late = yield* Effect.forkChild(Effect.flip(connect(t3)));

    yield* Deferred.await(isAsked);
    server.waits.clear();
    yield* connect(t3);
    yield* t3.disconnect;
    yield* Deferred.succeed(answers, true);

    expect(yield* Fiber.join(late)).toMatchObject({ message: 'You disconnected T3 meanwhile.' });
    expect(server.tokens.size).toBe(0);
    expect(yield* t3.find).toEqual({ state: 'off' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('takes the sign-in nowhere else, and says when T3 did not forget it', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;
    const other = yield* startT3;

    yield* connect(t3);
    // The other server takes the same request, so it would forget this one.
    server.tokens.forEach((token) => other.tokens.add(token));

    server.instead.set(
      '/revoke',
      HttpServerResponse.redirect(other.origin + '/revoke', { status: 307 }),
    );

    expect(yield* Effect.flip(t3.disconnect)).toMatchObject({ message: cannotForget });
    expect(other.tokens.size).toBe(1);
    expect(yield* t3.find).toEqual({ state: 'off' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('is not connected when T3 answers with an error', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;

    yield* connect(t3);

    server.instead.set(
      '/mcp',
      HttpServerResponse.jsonUnsafe({ jsonrpc: '2.0', id: 0, error: { code: -32_600 } }),
    );

    expect(yield* t3.find).toEqual({ state: 'stopped' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([
  ['damaged', '{"version":1,"other":true}'],
  ['newer', '{"version":2,"token":"one"}'],
] as const)('says when the saved sign-in is %s', ([state, text]) =>
  Effect.gen(function* () {
    const { t3, data, files } = yield* start;

    yield* files.writeFileString(data + '/t3.json', text);

    const found = yield* t3.find;

    expect(found.state).toBe('off');
    expect(found.problem).toContain(state);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps the code when it cannot save a sign-in', () =>
  Effect.gen(function* () {
    const { t3, server, data, files } = yield* start;

    server.codes.add(code);
    yield* files.writeFileString(data + '/t3.json', '{"version":2}');
    yield* Effect.flip(t3.connect(code));
    expect(server.codes).toContain(code);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('reads a sign-in from the first version', () =>
  Effect.gen(function* () {
    const { t3, server, data, files } = yield* start;

    server.tokens.add('one');
    yield* files.copyFile('tests/t3/fixtures/t3Version1.json', data + '/t3.json');
    expect(yield* t3.find).toEqual({ state: 'on' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps the new sign-in when T3 cannot forget the one before', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;

    yield* connect(t3);
    server.instead.set('/revoke', HttpServerResponse.empty({ status: 503 }));

    expect(yield* Effect.flip(connect(t3))).toMatchObject({ message: cannotForget });
    expect(yield* t3.find).toEqual({ state: 'on' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('goes on to disconnect when the window closes', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* start;

    yield* connect(t3);

    const reached = yield* Deferred.make<true>();
    const closed = yield* Deferred.make<true>();

    server.waits.set(
      '/.well-known/oauth-authorization-server',
      Effect.andThen(Deferred.succeed(reached, true), Deferred.await(closed)),
    );

    const disconnecting = yield* Effect.forkChild(t3.disconnect);

    yield* Deferred.await(reached);
    yield* Fiber.interrupt(disconnecting);
    yield* Deferred.succeed(closed, true);

    yield* Effect.sync(() => server.tokens.size).pipe(
      Effect.repeat({ until: (size) => size === 0, schedule: Schedule.spaced('20 millis') }),
      Effect.timeout('5 seconds'),
    );
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
