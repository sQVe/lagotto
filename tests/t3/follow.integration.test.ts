import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { expect } from 'vitest';

import { openedHere } from '../../src/app/t3/openedHere.ts';
import { remoteReader } from '../../src/app/t3/remotes.ts';
import { withT3 } from '../../src/app/t3/withT3.ts';
import type { T3 } from '../../src/core/t3/t3.ts';
import { runGit } from '../runGit.ts';
import { startT3 } from './fakeT3.ts';
import type { FakeThread } from './fakeT3.ts';
import { connectOther, platform, startLagotto } from './startLagotto.ts';

const start = Effect.gen(function* () {
  const { t3, server, files, connect } = yield* startLagotto;
  const repository = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const git = repository + '/.git';
  const allowed: string[] = [];
  const added = new Set([git]);

  yield* runGit(repository, ['init', '--quiet']);
  yield* connect(t3);
  yield* t3.follow(true);

  const find = withT3({
    t3,
    opening: {
      allow: ({ folder }) => allowed.push(folder),
      repositoryIn: () => Effect.undefined,
    },
    isAdded: (asked) => Effect.sync(() => added.has(asked)),
    rootOf: () => undefined,
  }).findT3({ repositories: [git] });

  const open = (threads: readonly Partial<FakeThread>[], folder = repository) => {
    server.computer = {
      name: 'desktop',
      projects: [{ id: 'lagotto', folder }],
      threads: threads.map((thread) => ({
        project: 'lagotto',
        status: 'completed',
        branch: 'main',
        ...thread,
      })),
    };
  };

  return { t3, server, files, repository, allowed, added, find, open, connectOther };
});

it.live('finds the thread that was opened last, once it has its worktree', () =>
  Effect.gen(function* () {
    const { find, open, repository, files } = yield* start;
    const folder = (yield* files.realPath(yield* files.makeTempDirectoryScoped())) + '/topic';

    yield* runGit(repository, ['worktree', 'add', '--quiet', '--orphan', '-b', 'topic', folder]);

    open([{ openedAt: 5 }, { openedAt: 9, folder }, {}]);
    expect(yield* find).toMatchObject({ opened: { folder, at: 9 } });

    open([{ openedAt: 5 }, { openedAt: 9, status: 'preparing' }]);
    expect((yield* find).opened).toEqual({ at: 9 });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('stays away from a project that the reader does not have, or a folder without Git', () =>
  Effect.gen(function* () {
    const { find, open, added, allowed, files } = yield* start;

    added.clear();
    open([{ openedAt: 1 }]);
    expect((yield* find).opened).toEqual({ at: 1 });

    open([{ openedAt: 2 }], yield* files.makeTempDirectoryScoped());
    expect((yield* find).opened).toEqual({ at: 2 });
    expect(allowed).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('leaves a project alone once the reader removed it, until they put it back', () =>
  Effect.gen(function* () {
    const { find, open, added, repository } = yield* start;
    const there = { opened: { folder: repository, at: 1 } };

    open([{ openedAt: 1 }]);
    expect(yield* find).toMatchObject(there);

    added.clear();
    expect((yield* find).opened).toEqual({ at: 1 });

    added.add(repository + '/.git');
    expect(yield* find).toMatchObject(there);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says nothing about the open thread while the reader turns it off', () =>
  Effect.gen(function* () {
    const { t3, find, open } = yield* start;

    open([{ openedAt: 1 }]);
    yield* t3.follow(false);
    expect(yield* find).toMatchObject({ state: 'on', isFollowing: false });
    expect(yield* find).not.toHaveProperty('opened');
    yield* t3.follow(true);
    expect(yield* find).toMatchObject({ isFollowing: true, opened: { at: 1 } });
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
    other.computer = {
      name: 'vps',
      projects: [{ id: 'lagotto', folder: '/there', remote }],
      threads: threads.map(({ branch = 'topic', openedAt = 0 }) => ({
        project: 'lagotto',
        status: 'completed',
        branch,
        openedAt,
      })),
    };
  };

  openThere();
  yield* connectOther(t3, other);

  const makeWorktree = Effect.gen(function* () {
    const folder = (yield* files.realPath(yield* files.makeTempDirectoryScoped())) + '/topic';

    yield* runGit(repository, ['worktree', 'add', '--quiet', '--orphan', '-b', 'topic', folder]);

    return folder;
  });

  return { ...started, other, openThere, makeWorktree };
});

const away = { computer: 'vps', branch: 'topic', remote };

it.live('goes to the worktree here of a thread that is opened on another computer', () =>
  Effect.gen(function* () {
    const { find, open, openThere, makeWorktree, allowed, repository } = yield* startBoth;
    const folder = yield* makeWorktree;

    open([{ openedAt: 5 }]);

    expect(yield* find).toMatchObject({ opened: { folder: repository, at: 5 } });

    openThere({ openedAt: 9 });
    expect(yield* find).toMatchObject({ opened: { folder } });
    expect(allowed).toContain(folder);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('says which branch only the other computer has', () =>
  Effect.gen(function* () {
    const { find, openThere, repository, added } = yield* startBoth;

    yield* find;
    openThere({ openedAt: 9 });

    expect(yield* find).toMatchObject({
      opened: { away: { ...away, repository: repository + '/.git' } },
    });

    added.clear();
    expect((yield* find).opened).not.toHaveProperty('away');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('does not count what was open on the other computer before', () =>
  Effect.gen(function* () {
    const { find, open, openThere, repository } = yield* startBoth;

    open([{ openedAt: 5 }]);
    openThere({ openedAt: 9 });
    expect(yield* find).toMatchObject({ opened: { folder: repository, at: 5 } });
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

    const at = (yield* find).opened?.at;

    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
    // The same thread is not opened again by the next look.
    expect((yield* find).opened?.at).toBe(at);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('stays when the thread that was opened last is gone from the other computer', () =>
  Effect.gen(function* () {
    const { find, openThere } = yield* startBoth;

    yield* find;
    openThere({ openedAt: 5, branch: 'earlier' }, { openedAt: 9 });

    const at = (yield* find).opened?.at;

    openThere({ openedAt: 5, branch: 'earlier' });
    expect((yield* find).opened).toEqual({ at });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('follows this computer while the other one does not answer', () =>
  Effect.gen(function* () {
    const { find, open, other, repository } = yield* startBoth;

    open([{ openedAt: 5 }]);
    // Longer than Lagotto may wait, but not than a test does to stop the server.
    other.waits.set('/api/orchestration/shell', Effect.sleep('4 seconds'));
    expect(yield* find).toMatchObject({ opened: { folder: repository } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('forgets what was open on a computer that ended the sign-in', () =>
  Effect.gen(function* () {
    const { find, open, openThere, server, repository } = yield* startBoth;

    open([{ openedAt: 5 }]);
    openThere();
    expect(yield* find).toMatchObject({ opened: { folder: repository } });

    server.tokens.clear();
    expect((yield* find).opened).not.toHaveProperty('folder');

    server.instead.set('/api/orchestration/shell', HttpServerResponse.empty({ status: 503 }));
    expect((yield* find).opened).not.toHaveProperty('folder');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('does not start to follow after a disconnect that came first', () =>
  Effect.gen(function* () {
    const { t3, server, connect } = yield* startLagotto;

    yield* connect(t3);
    yield* Effect.exit(t3.disconnect);
    yield* t3.follow(true);
    yield* connect(t3);

    expect(server.tokens.size).toBeGreaterThan(0);
    expect(yield* t3.find).toMatchObject({ state: 'on', isFollowing: false });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('looks again where the branch is when the thread is opened again', () =>
  Effect.gen(function* () {
    const { find, openThere, makeWorktree } = yield* startBoth;
    const folder = yield* makeWorktree;

    yield* find;
    openThere({ openedAt: 1 });
    expect(yield* find).toMatchObject({ opened: { folder } });

    yield* runGit(folder, ['checkout', '--quiet', '--orphan', 'something-else']);
    openThere({ openedAt: 2 });
    expect(yield* find).toMatchObject({ opened: { away } });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const isAdded = () => Effect.succeed(true);

/** Finds the thread that is open, in more or other projects. */
const findIn = (t3: T3, known: Parameters<typeof openedHere>[0], repositories: string[]) => {
  const findOpened = openedHere(known);

  return Effect.flatMap(t3.find, ({ opened = { at: 0 } }) => findOpened(opened, repositories));
};

it.live('finds the clone that has the branch', () =>
  Effect.gen(function* () {
    const { t3, files, repository, openThere, makeWorktree } = yield* startBoth;
    const empty = yield* files.realPath(yield* files.makeTempDirectoryScoped());
    const folder = yield* makeWorktree;

    yield* runGit(empty, ['init', '--quiet']);
    yield* runGit(empty, ['remote', 'add', 'origin', 'https://' + remote + '.git']);

    const opening = { allow: () => undefined };
    const both = [empty + '/.git', repository + '/.git'];
    const find = findIn(t3, { opening, isAdded, remotesOf: remoteReader(isAdded) }, both);

    yield* find;
    openThere({ openedAt: 1 });
    expect(yield* find).toMatchObject({ folder });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('neither runs Git in nor opens a project that is removed while it is looked up', () =>
  Effect.gen(function* () {
    const { t3, repository, openThere, makeWorktree } = yield* startBoth;
    const allowed: string[] = [];
    let isThere = true;

    yield* makeWorktree;

    const known = {
      opening: { allow: ({ folder }: { folder: string }) => allowed.push(folder) },
      isAdded: () => Effect.sync(() => isThere),
      remotesOf: () =>
        Effect.sync(() => {
          isThere = false;

          return [remote];
        }),
    };

    const find = findIn(t3, known, [repository + '/.git']);

    yield* find;
    openThere({ openedAt: 1 });
    isThere = true;
    expect(yield* find).not.toHaveProperty('folder');
    expect(allowed).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
