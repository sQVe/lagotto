import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber, Schedule } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { expect } from 'vitest';

import { startT3 } from './fakeT3.ts';
import { connectOther, platform, startLagotto } from './startLagotto.ts';

const code = 'READ-1';
const list = '/api/orchestration/shell';
const allOf = 0o777;
const onlyOwner = 0o600;

it.live.each([
  ['a code', code],
  ['a link of this computer', ' http://127.0.0.1:9/pair#token=' + code + ' '],
] as const)(
  'connects after the reader pastes %s, and stays connected after a restart',
  ([, pasted]) =>
    Effect.gen(function* () {
      const { t3, make, data, files, server } = yield* startLagotto;

      server.codes.add(code);
      expect(yield* t3.find).toMatchObject({ state: 'off', others: [] });
      expect(yield* t3.connect(pasted, false)).toBe(true);
      expect(yield* t3.find).toMatchObject({ state: 'on' });
      expect(yield* (yield* make).find).toMatchObject({ state: 'on' });

      const { mode } = yield* files.stat(data + '/t3.json');

      expect(mode & allOf).toBe(onlyOwner);
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('takes a link of this computer by another address as one of this computer', () =>
  Effect.gen(function* () {
    const { t3, server } = yield* startLagotto;
    const elsewhere = server.origin.replace('127.0.0.1', 'localhost');

    server.codes.add(code);
    expect(yield* t3.connect(elsewhere + '/pair#token=' + code, false)).toBe(true);
    expect(yield* t3.find).toMatchObject({ state: 'on', others: [] });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('takes a link of this computer over the network, and sends its code only here', () =>
  Effect.gen(function* () {
    const { t3, server } = yield* startLagotto;
    // It leads here, but is none of the addresses that always do.
    const network = server.origin.replace('127.0.0.1', '[::ffff:127.0.0.1]');

    server.codes.add(code);
    expect(yield* t3.connect(network + '/pair#token=' + code, false)).toBe(true);
    expect(server.tookAt).toEqual([new URL(server.origin).host]);
    expect(yield* t3.find).toMatchObject({ state: 'on', others: [] });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('connects to another computer, also when T3 is not connected on this one', () =>
  Effect.gen(function* () {
    const { t3 } = yield* startLagotto;
    const other = yield* startT3;

    other.computer = { ...other.computer, name: 'vps' };
    expect(yield* connectOther(t3, other)).toBe(false);

    expect(yield* t3.find).toMatchObject({ state: 'off', others: [{ name: 'vps', state: 'on' }] });

    other.tokens.clear();

    expect(yield* t3.find).toMatchObject({ others: [{ name: 'vps', state: 'ended' }] });

    yield* connectOther(t3, other);
    expect((yield* t3.find).others).toEqual([{ name: 'vps', state: 'on' }]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('finds the linked computer that a code is for', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* startLagotto;
    const [vps, desk] = [yield* startT3, yield* startT3];

    vps.computer = { ...vps.computer, name: 'vps' };
    desk.computer = { ...desk.computer, name: 'desk' };
    server.link(vps);
    server.link(desk);
    vps.codes.add(code);
    yield* connect(t3);

    expect(yield* t3.connect(code, true)).toBe(false);
    expect((yield* t3.find).others).toEqual([{ name: 'vps', state: 'on' }]);

    expect((yield* Effect.flip(t3.connect('OTHER', true))).message).toContain('did not take');

    // The code can be for the one that does not answer.
    desk.instead.set('/.well-known/t3/environment', HttpServerResponse.empty({ status: 503 }));
    expect((yield* Effect.flip(t3.connect('OTHER', true))).message).toContain('not reach desk');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('never tries a code for another computer on this one', () =>
  Effect.gen(function* () {
    const { t3, server } = yield* startLagotto;

    server.codes.add(code);

    expect((yield* Effect.flip(t3.connect(code, true))).message).toContain('could not find');
    expect(server.codes).toContain(code);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('gives a code to no address that is open to others or answers as another computer', () =>
  Effect.gen(function* () {
    const { t3, server } = yield* startLagotto;
    const [vps, stranger] = [yield* startT3, yield* startT3];

    vps.computer = { ...vps.computer, name: 'vps' };
    stranger.codes.add(code);
    server.link(stranger, 'http://vps.example');
    expect((yield* Effect.flip(t3.connect(code, true))).message).toContain('no https address');

    server.link(vps, stranger.origin);
    expect((yield* Effect.flip(t3.connect(code, true))).message).toContain('could not reach vps');
    expect(stranger.codes).toContain(code);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('forgets all computers on a disconnect, and says that T3 still has the sign-ins', () =>
  Effect.gen(function* () {
    const { t3, connect } = yield* startLagotto;

    yield* connect(t3);
    yield* connectOther(t3, yield* startT3);
    expect((yield* Effect.flip(t3.disconnect)).message).toContain('Revoke it there');
    expect(yield* t3.find).toMatchObject({ state: 'off', others: [] });
    // There is nothing left to revoke.
    yield* t3.disconnect;
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when T3 does not take a code, and keeps the sign-in from before', () =>
  Effect.gen(function* () {
    const { t3, connect } = yield* startLagotto;

    yield* connect(t3);
    expect((yield* Effect.flip(t3.connect(code, false))).message).toContain('Each one works once');
    expect(yield* t3.find).toMatchObject({ state: 'on' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('refuses a sign-in that may do more than read', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* startLagotto;

    server.approves = 'orchestration:read orchestration:operate';
    yield* Effect.flip(connect(t3));
    expect(yield* t3.find).toMatchObject({ state: 'off' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('sends no code to another computer without encryption', () =>
  Effect.gen(function* () {
    const { t3 } = yield* startLagotto;
    const { message } = yield* Effect.flip(t3.connect('http://vps.example/pair#token=A', false));

    expect(message).toContain('https');
    expect(yield* t3.find).toMatchObject({ others: [] });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when a link is damaged, and keeps its code', () =>
  Effect.gen(function* () {
    const { t3, server } = yield* startLagotto;
    const link = 'https://app.t3.codes/pair?host=#token=' + code;

    server.codes.add(code);
    expect((yield* Effect.flip(t3.connect(link, false))).message).toContain('damaged');
    expect(server.codes).toContain(code);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([
  ['ended', HttpServerResponse.empty({ status: 401 })],
  ['changed', HttpServerResponse.empty({ status: 404 })],
  ['changed', HttpServerResponse.jsonUnsafe({ sessions: [] })],
  ['stopped', HttpServerResponse.empty({ status: 503 })],
] as const)('says that T3 has %s, until it answers again', ([state, answer]) =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* startLagotto;

    yield* connect(t3);
    server.instead.set(list, answer);
    expect(yield* t3.find).toMatchObject({ state });

    server.instead.clear();
    expect(yield* t3.find).toMatchObject({ state: 'on' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when T3 does not run', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* startLagotto;

    yield* connect(t3);
    yield* server.stop;
    expect(yield* t3.find).toMatchObject({ state: 'stopped' });
    yield* Effect.flip(t3.disconnect);
    expect(yield* t3.find).toMatchObject({ state: 'missing' });
    expect((yield* Effect.flip(connect(t3))).message).toBe('T3 is not running on this computer.');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('stays apart when another Lagotto disconnects before T3 takes the code', () =>
  Effect.gen(function* () {
    const { t3, make, server, connect } = yield* startLagotto;
    const isAsked = yield* Deferred.make<true>();
    const answers = yield* Deferred.make<true>();

    server.waits.set(
      '/oauth/token',
      Effect.andThen(Deferred.succeed(isAsked, true), Deferred.await(answers)),
    );

    const connecting = yield* Effect.forkChild(Effect.flip(connect(t3)));

    yield* Deferred.await(isAsked);
    yield* (yield* make).disconnect;
    yield* Deferred.succeed(answers, true);

    expect((yield* Fiber.join(connecting)).message).toContain('Revoke it there');
    expect(yield* t3.find).toMatchObject({ state: 'off' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('takes the sign-in nowhere else', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* startLagotto;
    const other = yield* startT3;

    yield* connect(t3);
    // The other server takes the same request.
    server.tokens.forEach((token) => other.tokens.add(token));
    server.instead.set(list, HttpServerResponse.redirect(other.origin + list, { status: 307 }));
    expect(yield* t3.find).toMatchObject({ state: 'stopped' });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([
  ['damaged', '{"version":1,"other":true}'],
  ['newer', '{"version":2,"token":"one"}'],
] as const)('says when the saved sign-in is %s', ([state, text]) =>
  Effect.gen(function* () {
    const { t3, data, files } = yield* startLagotto;

    yield* files.writeFileString(data + '/t3.json', text);

    const found = yield* t3.find;

    expect(found.state).toBe('off');
    expect(found.problem).toContain(state);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps the code when it cannot save a sign-in', () =>
  Effect.gen(function* () {
    const { t3, server, data, files } = yield* startLagotto;

    server.codes.add(code);
    yield* files.writeFileString(data + '/t3.json', '{"version":2}');
    yield* Effect.flip(t3.connect(code, false));
    expect(server.codes).toContain(code);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('reads a sign-in from the first version', () =>
  Effect.gen(function* () {
    const { t3, server, data, files } = yield* startLagotto;

    server.tokens.add('one');
    yield* files.copyFile('tests/t3/fixtures/t3Version1.json', data + '/t3.json');
    expect(yield* t3.find).toMatchObject({ state: 'on', isFollowing: true });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('goes on to connect when the window closes', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* startLagotto;
    const reached = yield* Deferred.make<true>();
    const closed = yield* Deferred.make<true>();

    server.waits.set(
      '/oauth/token',
      Effect.andThen(Deferred.succeed(reached, true), Deferred.await(closed)),
    );

    const connecting = yield* Effect.forkChild(connect(t3));

    yield* Deferred.await(reached);
    yield* Fiber.interrupt(connecting);
    yield* Deferred.succeed(closed, true);

    yield* t3.find.pipe(
      Effect.repeat({
        until: ({ state }) => state === 'on',
        schedule: Schedule.spaced('20 millis'),
      }),
      Effect.timeout('5 seconds'),
    );
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
