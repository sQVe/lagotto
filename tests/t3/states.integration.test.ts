import { it } from '@effect/vitest';
import { Duration, Effect } from 'effect';
import { expect } from 'vitest';

import { remoteReader } from '../../src/app/t3/remotes.ts';
import { workFinder } from '../../src/app/t3/workFinder.ts';
import { runGit } from '../runGit.ts';
import { startT3 } from './fakeT3.ts';
import type { FakeComputer, FakeThread } from './fakeT3.ts';
import { connectOther, platform, startLagotto } from './startLagotto.ts';

const remote = 'github.com/sqve/lagotto';

const start = Effect.gen(function* () {
  const { t3, server, files, connect } = yield* startLagotto;
  const repository = yield* files.realPath(yield* files.makeTempDirectoryScoped());

  yield* runGit(repository, ['init', '--quiet']);
  yield* runGit(repository, ['remote', 'add', 'origin', 'git@github.com:sQVe/lagotto.git']);
  yield* connect(t3);

  const git = repository + '/.git';
  const findWork = workFinder(remoteReader(() => Effect.succeed(true)));
  const find = Effect.flatMap(t3.find, ({ threads }) => findWork(threads, [git]));

  const here = (threads: readonly Partial<FakeThread>[]): FakeComputer => ({
    name: 'desktop',
    projects: [{ id: 'lagotto', folder: repository, remote }],
    threads: threads.map((thread) => ({
      project: 'lagotto',
      status: 'completed',
      branch: 'main',
      ...thread,
    })),
  });

  const connectVps = Effect.gen(function* () {
    const other = yield* startT3;

    other.computer = { ...here([{ status: 'running', branch: 'topic' }]), name: 'vps' };
    yield* connectOther(t3, other);

    return other;
  });

  return { t3, server, git, repository, find, here, connectVps };
});

it.live.each([
  ['idle', { status: 'running', asks: 'waits' }],
  ['works', { status: 'running', asks: 'goes on' }],
  ['idle', { status: 'failed' }],
  ['works', { status: 'preparing', folder: '/work/topic' }],
  ['works', { status: 'queued' }],
  ['works', { status: 'starting' }],
  ['works', { status: 'running' }],
  ['works', { status: 'waiting' }],
  ['idle', { status: 'completed' }],
  ['idle', { status: 'interrupted' }],
  ['idle', { status: 'one that Lagotto does not know' }],
] as const)('%s for a thread with %o', ([state, thread]) =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computer = here([thread]);
    expect(yield* find).toMatchObject([{ state }]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('finds a thread without a worktree of its own in the folder of the project', () =>
  Effect.gen(function* () {
    const { server, find, here, repository } = yield* start;

    server.computer = here([{}, { folder: '/work/topic' }]);

    expect(yield* find).toEqual([
      { state: 'idle', title: 'Topic', folder: repository },
      { state: 'idle', title: 'Topic', folder: '/work/topic' },
    ]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('leaves out what T3 does not list itself, and threads that the reader is done with', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computer = here([
      { settled: true },
      { archived: true },
      { lineage: { relationshipToParent: 'subagent' } },
      { lineage: { sideChat: true } },
      { lineage: { workflowStep: true } },
      { delegatedFrom: { environmentId: 'laptop' } },
      { lineage: { relationshipToParent: 'fork' }, status: 'running' },
    ]);

    expect(yield* find).toMatchObject([{ state: 'works' }]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('finds the same repository on another computer', () =>
  Effect.gen(function* () {
    const { find, connectVps, git, server, here, repository } = yield* start;
    const other = yield* connectVps;
    const [thread] = other.computer.threads;

    server.computer = here([{}]);

    other.computer = {
      ...other.computer,
      projects: [
        ...other.computer.projects,
        { id: 'two', folder: '/other', remote: 'github.com/sqve/other' },
        { id: 'three', folder: '/none' },
      ],
      threads: ['lagotto', 'two', 'three'].flatMap((project) =>
        thread ? [{ ...thread, project }] : [],
      ),
    };

    expect(yield* find).toEqual([
      { state: 'idle', title: 'Topic', folder: repository },
      {
        state: 'works',
        title: 'Topic',
        elsewhere: { computer: 'vps', repository: git, branch: 'topic', remote },
      },
    ]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('lists the thread that was opened last first, on any computer', () =>
  Effect.gen(function* () {
    const { server, find, here, connectVps } = yield* start;
    const other = yield* connectVps;

    server.computer = here([
      { title: 'never opened' },
      { title: 'first', openedAt: 1 },
      { title: 'third', openedAt: 3 },
    ]);

    other.computer = { ...here([{ title: 'second', openedAt: 2 }]), name: 'vps' };

    expect((yield* find).map(({ title }) => title)).toEqual([
      'third',
      'second',
      'first',
      'never opened',
    ]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('has no states once T3 stops', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computer = here([{}]);
    yield* find;
    yield* server.stop;
    expect(yield* find).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('shows this computer at once while another one is slow', () =>
  Effect.gen(function* () {
    const { server, find, here, connectVps } = yield* start;
    const other = yield* connectVps;

    server.computer = here([{ status: 'running' }]);
    // Longer than Lagotto may wait, but not than a test does to stop the server.
    other.waits.set('/api/orchestration/shell', Effect.sleep('4 seconds'));

    const [duration, work] = yield* Effect.timed(find);

    expect(work).toHaveLength(1);
    expect(Duration.toMillis(duration)).toBeLessThan(2500);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
