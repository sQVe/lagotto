import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { expect } from 'vitest';

import { openedHere } from '../../src/app/t3/openedHere.ts';
import { runGit } from '../runGit.ts';
import type { FakeThread } from './fakeThreads.ts';
import { platform, startLagotto } from './startLagotto.ts';

const allOf = 0o777;
const onlyOwner = 0o600;
const code = 'READ-1';

const start = Effect.gen(function* () {
  const { t3, make, makeSlow, server, files, data, connect } = yield* startLagotto;
  const repository = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const git = repository + '/.git';
  const allowed: string[] = [];
  const added = new Set([git]);

  yield* runGit(repository, ['init', '--quiet']);
  server.codes.add(code);

  const find = openedHere({
    t3,
    opening: { allow: ({ folder }) => allowed.push(folder) },
    isAdded: (asked) => Effect.sync(() => added.has(asked)),
  });

  const open = (threads: readonly Partial<FakeThread>[], folder = repository) => {
    server.computers = [
      {
        name: 'desktop',
        projects: [{ id: 'lagotto', folder }],
        threads: threads.map((thread, index) => ({
          id: 'thread-' + index,
          project: 'lagotto',
          status: 'completed',
          branch: 'main',
          ...thread,
        })),
      },
    ];
  };

  return {
    t3,
    make,
    makeSlow,
    server,
    files,
    data,
    repository,
    allowed,
    added,
    find,
    open,
    connect,
  };
});

it.live.each([
  ['a code', code],
  ['a link', ' https://t3.example/pair#token=' + code + ' '],
])('follows after the reader pastes %s, also after a restart', ([, pasted]) =>
  Effect.gen(function* () {
    const { t3, make, find, open, repository, allowed, files, data } = yield* start;

    open([{ openedAt: 1 }]);
    expect(yield* find).toEqual({ follow: { state: 'never' } });

    yield* t3.follow(true, pasted);

    expect(yield* find).toEqual({
      follow: { state: 'on', opened: { folder: repository, at: 1 } },
    });

    expect(allowed).toEqual([repository]);
    expect(yield* (yield* make).findOpened).toMatchObject({ state: 'on' });

    const { mode } = yield* files.stat(data + '/t3-follow.json');

    expect(mode & allOf).toBe(onlyOwner);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('finds the thread that was opened last, once it has its worktree', () =>
  Effect.gen(function* () {
    const { t3, find, open, repository, files } = yield* start;
    const folder = (yield* files.realPath(yield* files.makeTempDirectoryScoped())) + '/topic';

    yield* runGit(repository, ['worktree', 'add', '--quiet', '--orphan', '-b', 'topic', folder]);
    yield* t3.follow(true, code);

    open([{ openedAt: 5 }, { openedAt: 9, folder }, {}]);
    expect(yield* find).toMatchObject({ follow: { opened: { folder, at: 9 } } });

    open([{ openedAt: 5 }, { openedAt: 9, status: 'preparing' }]);
    expect(yield* find).toEqual({ follow: { state: 'on', opened: { at: 9 } } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('stays away from a project that the reader does not have, or a folder without Git', () =>
  Effect.gen(function* () {
    const { t3, find, open, added, allowed, files } = yield* start;

    yield* t3.follow(true, code);
    added.clear();
    open([{ openedAt: 1 }]);
    expect(yield* find).toEqual({ follow: { state: 'on', opened: { at: 1 } } });

    open([{ openedAt: 2 }], yield* files.makeTempDirectoryScoped());
    expect(yield* find).toEqual({ follow: { state: 'on', opened: { at: 2 } } });
    expect(allowed).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('leaves a project alone once the reader removed it, until they put it back', () =>
  Effect.gen(function* () {
    const { t3, find, open, added, repository } = yield* start;
    const there = { follow: { opened: { folder: repository, at: 1 } } };

    yield* t3.follow(true, code);
    open([{ openedAt: 1 }]);
    expect(yield* find).toMatchObject(there);

    added.clear();
    expect(yield* find).toEqual({ follow: { state: 'on', opened: { at: 1 } } });

    added.add(repository + '/.git');
    expect(yield* find).toMatchObject(there);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps the sign-in while the reader turns it off', () =>
  Effect.gen(function* () {
    const { t3, find } = yield* start;

    yield* t3.follow(true, code);
    yield* t3.follow(false, undefined);
    expect(yield* find).toEqual({ follow: { state: 'off' } });
    yield* t3.follow(true, undefined);
    expect(yield* find).toEqual({ follow: { state: 'on' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('looks again once the reader turns it back on', () =>
  Effect.gen(function* () {
    const { makeSlow, open } = yield* start;
    const t3 = yield* makeSlow;

    yield* t3.follow(true, code);
    open([{ openedAt: 1 }]);
    expect(yield* t3.findOpened).toMatchObject({ opened: { at: 1 } });
    yield* t3.follow(false, undefined);
    open([{ openedAt: 2 }]);
    yield* t3.follow(true, undefined);
    expect(yield* t3.findOpened).toMatchObject({ opened: { at: 2 } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when T3 does not take a code', () =>
  Effect.gen(function* () {
    const { t3, find } = yield* start;

    yield* t3.follow(true, code);

    const { message } = yield* Effect.flip(t3.follow(true, code));

    expect(message).toContain('Each one works once');
    // The sign-in from before still works.
    expect(yield* find).toEqual({ follow: { state: 'on' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([
  ['ended', HttpServerResponse.empty({ status: 401 })],
  ['changed', HttpServerResponse.empty({ status: 404 })],
  ['changed', HttpServerResponse.jsonUnsafe({ sessions: [] })],
  ['stopped', HttpServerResponse.empty({ status: 503 })],
] as const)('no longer follows when the list has %s', ([state, answer]) =>
  Effect.gen(function* () {
    const { t3, find, server } = yield* start;

    yield* t3.follow(true, code);
    server.instead.set('/api/orchestration/shell', answer);
    expect(yield* find).toEqual({ follow: { state } });

    server.instead.clear();
    expect(yield* find).toEqual({ follow: { state: 'on' } });
    yield* server.stop;
    expect(yield* find).toEqual({ follow: { state: 'stopped' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('forgets its sign-in on a disconnect, and says that T3 still has one', () =>
  Effect.gen(function* () {
    const { t3, find, connect } = yield* start;

    yield* connect(t3);
    yield* t3.follow(true, code);
    expect((yield* Effect.flip(t3.disconnect)).message).toContain('Revoke it there');
    expect(yield* find).toEqual({ follow: { state: 'never' } });
    yield* t3.disconnect;
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('ends the sign-in for the threads also when it cannot forget the one to follow', () =>
  Effect.gen(function* () {
    const { t3, server, files, data, connect } = yield* start;

    yield* connect(t3);
    yield* files.writeFileString(data + '/t3-follow.json', '{"version":2}');
    yield* Effect.flip(t3.disconnect);
    expect(server.tokens.size).toBe(0);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps the code when it cannot save a sign-in', () =>
  Effect.gen(function* () {
    const { t3, server, files, data } = yield* start;

    yield* files.writeFileString(data + '/t3-follow.json', '{"version":2}');
    yield* Effect.flip(t3.follow(true, code));
    expect(server.codes).toContain(code);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('does not follow when another Lagotto disconnects before T3 takes the code', () =>
  Effect.gen(function* () {
    const { t3, make, find, server } = yield* start;
    const isAsked = yield* Deferred.make<true>();
    const answers = yield* Deferred.make<true>();

    server.waits.set(
      '/oauth/token',
      Effect.andThen(Deferred.succeed(isAsked, true), Deferred.await(answers)),
    );

    const turning = yield* Effect.forkChild(Effect.flip(t3.follow(true, code)));

    yield* Deferred.await(isAsked);
    yield* (yield* make).disconnect;
    yield* Deferred.succeed(answers, true);

    expect((yield* Fiber.join(turning)).message).toContain('Revoke it there');
    expect(yield* find).toEqual({ follow: { state: 'never' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([
  ['damaged', '{"version":1,"token":1}'],
  ['newer', '{"version":2,"token":"one"}'],
] as const)('says when the saved sign-in is %s', ([state, text]) =>
  Effect.gen(function* () {
    const { find, files, data } = yield* start;

    yield* files.writeFileString(data + '/t3-follow.json', text);

    const { follow } = yield* find;

    expect(follow?.state).toBe('never');
    expect(follow?.problem).toContain(state);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
