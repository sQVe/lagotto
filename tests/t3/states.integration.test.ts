import { it } from '@effect/vitest';
import { DateTime, Duration, Effect } from 'effect';
import { expect } from 'vitest';

import { workFinder } from '../../src/app/t3/workFinder.ts';
import type { WorkState } from '../../src/core/t3/work.ts';
import { runGit } from '../runGit.ts';
import type { FakeComputer, FakeThread } from './fakeThreads.ts';
import { platform, startLagotto } from './startLagotto.ts';

/** Longer than Lagotto may wait, but not than a test does to stop the server. */
const longWait = Effect.sleep('4 seconds');

const start = Effect.gen(function* () {
  const { t3, server, files, connect } = yield* startLagotto;
  const repository = yield* files.realPath(yield* files.makeTempDirectoryScoped());

  yield* runGit(repository, ['init', '--quiet']);
  yield* runGit(repository, ['remote', 'add', 'origin', 'git@github.com:sQVe/lagotto.git']);
  yield* connect(t3);

  const git = repository + '/.git';
  const find = workFinder(t3, () => Effect.succeed(true))([git]);

  const here = (threads: readonly Partial<FakeThread>[]): FakeComputer => ({
    name: 'desktop',
    projects: [{ id: 'lagotto', folder: repository, remote: 'github.com/sqve/lagotto' }],
    threads: threads.map((thread, index) => ({
      id: 'here-' + index,
      project: 'lagotto',
      status: 'completed',
      branch: 'main',
      ...thread,
    })),
  });

  return { t3, server, git, repository, find, here };
});

it.live.each([
  ['idle', { status: 'running', waitingForInput: true }],
  ['idle', { status: 'failed' }],
  ['works', { status: 'preparing' }],
  ['works', { status: 'queued' }],
  ['works', { status: 'starting' }],
  ['works', { status: 'running' }],
  ['works', { status: 'waiting' }],
  ['idle', { status: 'completed' }],
  ['idle', { status: 'interrupted' }],
  ['idle', { status: 'one that Lagotto does not know' }],
] as const)('%s for a thread with %o', ([state, thread]) =>
  Effect.gen(function* () {
    const { server, find, here, repository } = yield* start;

    server.computers = [here([thread])];

    // Without a worktree of its own, it works in the folder of the project.
    expect(yield* find).toEqual({
      state: 'on',
      computers: [],
      work: [{ state, title: 'Topic', folder: repository }],
    });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('leaves out settled threads and never reads those of subagents', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computers = [
      here([
        { settled: true },
        { relationship: 'subagent' },
        { delegatedFrom: { environmentId: 'laptop' } },
        { relationship: 'fork' },
      ]),
    ];

    expect((yield* find).work).toHaveLength(1);
    expect(server.read).toEqual(['here-3']);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('reads a thread again only once its status changes', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computers = [here([{ status: 'running' }, {}, {}])];
    yield* find;
    yield* find;
    expect(server.read.toSorted()).toEqual(['here-0', 'here-1', 'here-2']);

    server.computers = [here([{ folder: '/work/new' }, {}, {}])];

    expect((yield* find).work[0]).toEqual({
      state: 'idle',
      title: 'Topic',
      folder: '/work/new',
    });

    expect(server.read.slice(3)).toEqual(['here-0']);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('finds the same repository on another computer, and does without one that is away', () =>
  Effect.gen(function* () {
    const { server, find, here, git, repository } = yield* start;
    const branch = 'feat/one';

    const laptop: FakeComputer = {
      name: 'laptop',
      projects: [
        { id: 'one', folder: '/there', remote: 'github.com/sqve/lagotto' },
        { id: 'two', folder: '/other', remote: 'github.com/sqve/other' },
        { id: 'three', folder: '/none' },
      ],
      threads: ['one', 'two', 'three'].map((project) => ({
        id: project,
        project,
        status: 'running',
        branch,
      })),
    };

    server.computers = [here([{}]), laptop, { ...laptop, name: 'gone', isAway: true }];

    const { work, computers } = yield* find;

    expect(computers).toEqual(['laptop']);

    expect(work).toEqual([
      { state: 'idle', title: 'Topic', folder: repository },
      {
        state: 'works',
        title: 'Topic',
        elsewhere: {
          computer: 'laptop',
          repository: git,
          branch,
          remote: 'github.com/sqve/lagotto',
        },
      },
    ]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

const at = (minute: number) => ({ updatedAt: '2026-01-01T00:0' + minute + ':00.000Z' });

it.live('starts with the thread whose state changed last, on any computer', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    const show = (first: Partial<FakeThread>) => {
      server.computers = [
        here([
          { title: 'one', status: 'running', ...first },
          { title: 'three', ...at(3) },
        ]),
        { ...here([{ title: 'two', ...at(2) }]), name: 'laptop' },
      ];
    };

    const titles = Effect.map(find, ({ work }) => work.map(({ title }) => title));

    show(at(1));
    expect(yield* titles).toEqual(['three', 'two', 'one']);
    // An agent that goes on working changes its thread all the time.
    show(at(4));
    expect(yield* titles).toEqual(['three', 'two', 'one']);
    show({ ...at(5), waitingForInput: true });
    expect(yield* titles).toEqual(['one', 'three', 'two']);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('starts with a thread whose agent started and stopped between two looks', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    const show = (run: string, folder: string) => {
      server.computers = [
        here([
          { title: 'one', run, folder, ...at(1) },
          { title: 'two', folder: '/work/two', ...at(2) },
        ]),
      ];
    };

    const titles = Effect.map(find, ({ work }) => work.map(({ title }) => title));

    show('first', '/work/one');
    expect(yield* titles).toEqual(['two', 'one']);
    show('second', '/work/new');
    // The agent can have gone to another branch too.

    expect((yield* find).work).toMatchObject([
      { title: 'one', folder: '/work/new' },
      { title: 'two' },
    ]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('goes by the clock here when that of another computer is ahead', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    const ahead = {
      title: 'ahead',
      updatedAt: DateTime.formatIso(DateTime.add(yield* DateTime.now, { minutes: 2 })),
    };

    const show = (status: string) => {
      server.computers = [here([{ title: 'here', status }]), { ...here([ahead]), name: 'laptop' }];
    };

    show('running');
    expect((yield* find).work.map(({ title }) => title)).toEqual(['ahead', 'here']);
    show('completed');
    expect((yield* find).work.map(({ title }) => title)).toEqual(['here', 'ahead']);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('has no states once T3 stops', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computers = [here([{}])];
    yield* find;
    yield* server.stop;
    expect(yield* find).toEqual({ state: 'stopped', work: [] });
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('shows this computer at once while another one is slow or links are off', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computers = [here([{ status: 'running' }]), { ...here([{}]), name: 'slow' }];
    server.waits.set('slow', longWait);
    server.waits.set('t3_environment_links', longWait);

    const [duration, { work }] = yield* Effect.timed(find);

    expect(work).toHaveLength(1);
    expect(Duration.toMillis(duration)).toBeLessThan(2500);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('shows the threads that it read while it reads the others', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computers = [here([{}, {}, {}])];
    server.waits.set('here-1', longWait);
    expect((yield* find).work).toHaveLength(2);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('reads a thread again that changed twice while others were read', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    const findUntil = (state: WorkState, folder: string) =>
      Effect.repeat(find, {
        until: ({ work }) => work.some((one) => one.state === state && one.folder === folder),
      }).pipe(Effect.timeout('10 seconds'));

    server.computers = [here([{ status: 'running', folder: '/work/old' }, {}])];
    server.waits.set('here-1', longWait);
    yield* findUntil('works', '/work/old');
    server.computers = [here([{ folder: '/work/new' }, {}])];
    yield* findUntil('idle', '/work/old');
    server.computers = [here([{ status: 'running', folder: '/work/new' }, {}])];
    yield* findUntil('works', '/work/new');
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('finds other computers also when T3 takes long to name them', () =>
  Effect.gen(function* () {
    const { server, find, here } = yield* start;

    server.computers = [here([]), { ...here([{ status: 'running' }]), name: 'laptop' }];
    server.waits.set('t3_environment_links', Effect.sleep('1500 millis'));
    yield* find;
    yield* find;
    expect((yield* find).work).toHaveLength(1);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
