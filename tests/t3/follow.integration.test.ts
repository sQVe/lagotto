import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { expect } from 'vitest';

import { openedHere } from '../../src/app/t3/openedHere.ts';
import { remoteReader } from '../../src/app/t3/remotes.ts';
import { runGit } from '../runGit.ts';
import { startT3 } from './fakeT3.ts';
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

  const isKnown = (asked: string) => Effect.sync(() => added.has(asked));

  const find = openedHere({
    t3,
    opening: { allow: ({ folder }) => allowed.push(folder) },
    isAdded: isKnown,
    remotesOf: remoteReader(isKnown),
  })([git]);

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
  ['a link of this computer', ' http://127.0.0.1:9/pair#token=' + code + ' '],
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
    yield* files.writeFileString(data + '/t3-follow.json', '{"version":3}');
    yield* Effect.flip(t3.disconnect);
    expect(server.tokens.size).toBe(0);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps the code when it cannot save a sign-in', () =>
  Effect.gen(function* () {
    const { t3, server, files, data } = yield* start;

    yield* files.writeFileString(data + '/t3-follow.json', '{"version":3}');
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
  ['newer', '{"version":3,"token":"one"}'],
] as const)('says when the saved sign-in is %s', ([state, text]) =>
  Effect.gen(function* () {
    const { find, files, data } = yield* start;

    yield* files.writeFileString(data + '/t3-follow.json', text);

    const { follow } = yield* find;

    expect(follow?.state).toBe('never');
    expect(follow?.problem).toContain(state);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const remote = 'example.com/lagotto';

/** Follows this computer and another one, which has a clone of the same repository. */
const startBoth = Effect.gen(function* () {
  const started = yield* start;
  const { repository, t3, files } = started;
  const other = yield* startT3;

  yield* runGit(repository, ['remote', 'add', 'origin', 'https://' + remote + '.git']);

  const openThere = (...threads: readonly Partial<FakeThread>[]) => {
    other.computers = [
      {
        name: 'vps',
        projects: [{ id: 'lagotto', folder: '/there', remote }],
        threads: threads.map(({ branch = 'topic', openedAt = 0 }, index) => ({
          id: 'there-' + index,
          project: 'lagotto',
          status: 'completed',
          branch,
          openedAt,
        })),
      },
    ];
  };

  const link = (made: string) => {
    other.codes.add(made);

    return 'https://app.t3.codes/pair?host=' + encodeURIComponent(other.origin) + '#token=' + made;
  };

  openThere();
  yield* t3.follow(true, code);
  yield* t3.follow(true, link('THERE-1'));

  const makeWorktree = Effect.gen(function* () {
    const folder = (yield* files.realPath(yield* files.makeTempDirectoryScoped())) + '/topic';

    yield* runGit(repository, ['worktree', 'add', '--quiet', '--orphan', '-b', 'topic', folder]);

    return folder;
  });

  return { ...started, other, openThere, link, makeWorktree };
});

const away = { computer: 'vps', branch: 'topic', remote };

it.live('goes to the worktree here of a thread that is opened on another computer', () =>
  Effect.gen(function* () {
    const { find, open, openThere, makeWorktree, allowed, repository } = yield* startBoth;
    const folder = yield* makeWorktree;

    open([{ openedAt: 5 }]);

    expect(yield* find).toEqual({
      follow: {
        state: 'on',
        opened: { folder: repository, at: 5 },
        others: [{ name: 'vps', state: 'on' }],
      },
    });

    openThere({ openedAt: 9 });
    expect(yield* find).toMatchObject({ follow: { opened: { folder } } });
    expect(allowed).toContain(folder);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says which branch only the other computer has', () =>
  Effect.gen(function* () {
    const { find, openThere, repository, added } = yield* startBoth;

    yield* find;
    openThere({ openedAt: 9 });

    expect(yield* find).toMatchObject({
      follow: { opened: { away: { ...away, repository: repository + '/.git' } } },
    });

    added.clear();
    expect((yield* find).follow?.opened).not.toHaveProperty('away');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('does not count what was open on the other computer before', () =>
  Effect.gen(function* () {
    const { find, open, openThere, repository } = yield* startBoth;

    open([{ openedAt: 5 }]);
    openThere({ openedAt: 9 });
    expect(yield* find).toMatchObject({ follow: { opened: { folder: repository, at: 5 } } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live.each([
  ['late', 9],
  ['early', Number.MAX_SAFE_INTEGER],
] as const)('goes by the clock here when the one of the other computer is %s', ([, openedAt]) =>
  Effect.gen(function* () {
    const { find, openThere } = yield* startBoth;
    const before = Date.now();

    yield* find;
    openThere({ openedAt });

    const at = (yield* find).follow?.opened?.at;

    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
    // The same thread is not opened again by the next look.
    expect((yield* find).follow?.opened?.at).toBe(at);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('stays when the thread that was opened last is gone from the other computer', () =>
  Effect.gen(function* () {
    const { find, openThere } = yield* startBoth;

    yield* find;
    openThere({ openedAt: 5, branch: 'earlier' }, { openedAt: 9 });

    const at = (yield* find).follow?.opened?.at;

    openThere({ openedAt: 5, branch: 'earlier' });
    expect((yield* find).follow?.opened).toEqual({ at });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('follows this computer while the other one does not answer', () =>
  Effect.gen(function* () {
    const { find, open, other, repository } = yield* startBoth;

    open([{ openedAt: 5 }]);
    // Longer than Lagotto may wait, but not than a test does to stop the server.
    other.waits.set('/api/orchestration/shell', Effect.sleep('4 seconds'));
    expect(yield* find).toMatchObject({ follow: { opened: { folder: repository } } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when the other computer ended the sign-in, until the reader adds it again', () =>
  Effect.gen(function* () {
    const { t3, find, other, link } = yield* startBoth;

    other.appTokens.clear();

    expect(yield* find).toMatchObject({
      follow: { state: 'on', others: [{ name: 'vps', state: 'ended' }] },
    });

    yield* t3.follow(true, link('THERE-2'));
    expect((yield* find).follow?.others).toEqual([{ name: 'vps', state: 'on' }]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('forgets the other computer too on a disconnect', () =>
  Effect.gen(function* () {
    const { t3, find } = yield* startBoth;

    expect((yield* Effect.flip(t3.disconnect)).message).toContain('Revoke it there');
    expect(yield* find).toEqual({ follow: { state: 'never' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('sends no code to another computer without encryption', () =>
  Effect.gen(function* () {
    const { t3, find } = yield* start;
    const { message } = yield* Effect.flip(t3.follow(true, 'http://vps.example/pair#token=A'));

    expect(message).toContain('https');
    expect(yield* find).toEqual({ follow: { state: 'never' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('takes a link of this computer by another address as one of this computer', () =>
  Effect.gen(function* () {
    const { t3, find, server } = yield* start;
    const elsewhere = server.origin.replace('127.0.0.1', 'localhost');

    yield* t3.follow(true, elsewhere + '/pair#token=' + code);
    expect(yield* find).toEqual({ follow: { state: 'on' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('goes on with the sign-in from before other computers could be followed', () =>
  Effect.gen(function* () {
    const { t3, find, files, data } = yield* start;

    yield* t3.follow(true, code);

    const file = data + '/t3-follow.json';
    const text = yield* files.readFileString(file);

    expect(text).toContain('"version":2');
    yield* files.writeFileString(file, text.replace('"version":2', '"version":1'));
    expect(yield* find).toEqual({ follow: { state: 'on' } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says when a link is damaged, and keeps its code', () =>
  Effect.gen(function* () {
    const { t3, server } = yield* start;
    const link = 'https://app.t3.codes/pair?host=#token=' + code;

    expect((yield* Effect.flip(t3.follow(true, link))).message).toContain('damaged');
    expect(server.codes).toContain(code);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('looks again where the branch is when the thread is opened again', () =>
  Effect.gen(function* () {
    const { find, openThere, makeWorktree } = yield* startBoth;
    const folder = yield* makeWorktree;

    yield* find;
    openThere({ openedAt: 1 });
    expect(yield* find).toMatchObject({ follow: { opened: { folder } } });

    yield* runGit(folder, ['checkout', '--quiet', '--orphan', 'something-else']);
    openThere({ openedAt: 2 });
    expect(yield* find).toMatchObject({ follow: { opened: { away } } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const isAdded = () => Effect.succeed(true);

it.live('finds the clone that has the branch', () =>
  Effect.gen(function* () {
    const { t3, files, repository, openThere, makeWorktree } = yield* startBoth;
    const empty = yield* files.realPath(yield* files.makeTempDirectoryScoped());
    const folder = yield* makeWorktree;

    yield* runGit(empty, ['init', '--quiet']);
    yield* runGit(empty, ['remote', 'add', 'origin', 'https://' + remote + '.git']);

    const opening = { allow: () => undefined };
    const both = [empty + '/.git', repository + '/.git'];
    const find = openedHere({ t3, opening, isAdded, remotesOf: remoteReader(isAdded) })(both);

    yield* find;
    openThere({ openedAt: 1 });
    expect(yield* find).toMatchObject({ follow: { opened: { folder } } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('neither runs Git in nor opens a project that is removed while it is looked up', () =>
  Effect.gen(function* () {
    const { t3, repository, openThere, makeWorktree } = yield* startBoth;
    const allowed: string[] = [];
    let isThere = true;

    yield* makeWorktree;

    const find = openedHere({
      t3,
      opening: { allow: ({ folder }) => allowed.push(folder) },
      isAdded: () => Effect.sync(() => isThere),
      remotesOf: () =>
        Effect.sync(() => {
          isThere = false;

          return [remote];
        }),
    })([repository + '/.git']);

    yield* find;
    openThere({ openedAt: 1 });
    isThere = true;
    expect((yield* find).follow?.opened).not.toHaveProperty('folder');
    expect(allowed).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
