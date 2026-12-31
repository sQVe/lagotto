import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { expect } from 'vitest';

import { withT3 } from '../../src/app/t3/withT3.ts';
import { workFinder } from '../../src/app/t3/workFinder.ts';
import { ReviewError } from '../../src/core/review.ts';
import type { T3 } from '../../src/core/t3/t3.ts';
import { runGit } from '../runGit.ts';
import { platform, startLagotto } from './startLagotto.ts';

const start = Effect.gen(function* () {
  const { t3, server, files, connect, make: other } = yield* startLagotto;
  const root = yield* files.realPath(yield* files.makeTempDirectoryScoped());

  const make = Effect.fnUntraced(function* (name: string) {
    const folder = root + '/' + name;

    yield* files.makeDirectory(folder);
    yield* runGit(folder, ['init', '--quiet']);

    return folder;
  });

  const garden = yield* make('garden');
  const shed = yield* make('shed');

  yield* runGit(garden, ['remote', 'add', 'origin', 'git@example.com:acme/garden.git']);
  yield* files.makeDirectory(root + '/scratch');
  yield* files.makeDirectory(root + '/broken');
  yield* files.writeFileString(root + '/broken/.git', 'nothing that Git wrote');
  // What is left of a worktree that was deleted.
  yield* files.makeDirectory(root + '/deleted');
  yield* connect(t3);

  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const ran: string[] = [];

  const recording = ChildProcessSpawner.make((command) => {
    if (ChildProcess.isStandardCommand(command)) {
      ran.push(JSON.stringify([command.options.cwd, command.args]));
    }

    return spawner.spawn(command);
  });

  const find = workFinder(
    t3,
    () => Effect.succeed(true),
    root,
  )([garden + '/.git']).pipe(
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, recording),
  );

  return { t3, other, server, root, make, garden, shed, find, ran };
});

const answersFor = (t3: T3) =>
  withT3({
    t3,
    opening: { allow: () => {}, repositoryIn: () => Effect.undefined },
    isAdded: () => Effect.succeed(true),
    home: undefined,
    rootOf: () => undefined,
  });

const thread = { status: 'running', branch: 'topic' };

it.live('finds the projects of T3 that Lagotto does not have, without Git in them', () =>
  Effect.gen(function* () {
    const { server, root, garden, shed, find, ran } = yield* start;
    const shedRemote = 'example.com/acme/shed';

    server.computers = [
      {
        name: 'desktop',
        projects: [
          { id: 'one', folder: garden, remote: 'example.com/acme/garden' },
          { id: 'two', folder: shed, remote: shedRemote },
          { id: 'three', folder: root + '/scratch' },
          { id: 'four', folder: root + '/gone', remote: 'example.com/acme/gone' },
          { id: 'five', folder: root + '/broken' },
        ],
        threads: [
          { ...thread, id: 'a', project: 'two', title: 'Here', folder: shed },
          { ...thread, id: 'b', project: 'one', title: 'Known', folder: garden },
          { ...thread, id: 'd', project: 'two', title: 'Deleted', folder: root + '/deleted' },
        ],
      },
      {
        name: 'server',
        projects: [{ id: 'far', folder: '/srv/shed', remote: shedRemote }],
        threads: [{ ...thread, id: 'c', project: 'far', title: 'There' }],
      },
    ];

    const { newProjects = [] } = yield* find;

    expect(newProjects).toMatchObject([{ folder: shed, path: '~/shed' }]);

    const threads = newProjects.flatMap((project) => project.threads);

    expect(threads.toSorted((one, other) => one.title.localeCompare(other.title))).toEqual([
      { state: 'works', title: 'Here', folder: shed },
      { state: 'works', title: 'There', computer: 'server' },
    ]);

    expect(ran).not.toEqual([]);
    expect(ran.filter((command) => !command.includes(garden))).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('leaves out another clone or worktree of a project that is here', () =>
  Effect.gen(function* () {
    const { server, garden, make, find } = yield* start;
    const clone = yield* make('clone');
    const worktree = garden + '-topic';
    const nested = yield* make('garden/nested');

    yield* runGit(garden, ['commit', '--quiet', '--allow-empty', '--message', 'Start']);
    yield* runGit(garden, ['worktree', 'add', '--quiet', '-b', 'topic', worktree]);

    server.computers = [
      {
        name: 'desktop',
        projects: [
          { id: 'one', folder: clone, remote: 'example.com/acme/garden' },
          { id: 'two', folder: garden },
          { id: 'three', folder: worktree },
          { id: 'four', folder: nested },
        ],
        threads: [],
      },
    ];

    const { newProjects } = yield* find;

    // A repository inside another one is a project of its own.
    expect(newProjects?.map(({ folder }) => folder)).toEqual([nested]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('offers the folders of a project only while T3 is connected', () =>
  Effect.gen(function* () {
    const { t3, server, root, shed } = yield* start;

    server.computers = [{ name: 'desktop', projects: [{ id: 'two', folder: shed }], threads: [] }];

    const { isOffered, findT3, disconnectT3 } = answersFor(t3);

    expect(isOffered(shed)).toBe(false);
    yield* findT3({ repositories: [] });
    expect(isOffered(shed)).toBe(true);
    expect(isOffered(root)).toBe(false);

    // A window that has the project already must not take it from one that still lists it.
    yield* findT3({ repositories: [shed + '/.git'] });
    expect(isOffered(shed)).toBe(true);

    const asking = yield* Effect.forkChild(findT3({ repositories: [] }));

    yield* Effect.yieldNow;
    yield* disconnectT3();
    yield* Fiber.join(asking);
    expect(isOffered(shed)).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

/** Lets a test hold back the next answer about T3, after T3 gave it. */
const holdingBack = Effect.fnUntraced(function* (t3: T3) {
  const isRead = yield* Deferred.make<undefined>();
  const goesOn = yield* Deferred.make<undefined>();
  let isHeld = false;

  const find = Effect.suspend(() => {
    if (!isHeld) {
      return t3.find;
    }

    isHeld = false;

    return t3.find.pipe(
      Effect.tap(() => Deferred.succeed(isRead, undefined)),
      Effect.tap(() => Deferred.await(goesOn)),
    );
  });

  const answers = answersFor({ ...t3, find });

  const holdBack = Effect.gen(function* () {
    isHeld = true;

    const slow = yield* Effect.forkChild(answers.findT3({ repositories: [] }));

    yield* Deferred.await(isRead);

    return { goOn: Effect.andThen(Deferred.succeed(goesOn, undefined), Fiber.join(slow)) };
  });

  return { ...answers, holdBack };
});

it.live('forgets the folders of T3 when another Lagotto disconnects', () =>
  Effect.gen(function* () {
    const { t3, server, shed, other } = yield* start;

    server.computers = [{ name: 'desktop', projects: [{ id: 'two', folder: shed }], threads: [] }];

    const { isOffered, findT3, holdBack } = yield* holdingBack(t3);

    yield* findT3({ repositories: [] });
    expect(isOffered(shed)).toBe(true);

    const { goOn } = yield* holdBack;

    yield* (yield* other).disconnect;
    yield* findT3({ repositories: [] });
    expect(isOffered(shed)).toBe(false);

    // The other window asked before, and hears later.
    expect((yield* goOn).newProjects).toHaveLength(1);
    expect(isOffered(shed)).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('keeps the folders of a new connection when an older answer comes late', () =>
  Effect.gen(function* () {
    const { t3, server, shed } = yield* start;

    server.computers = [{ name: 'desktop', projects: [{ id: 'two', folder: shed }], threads: [] }];
    server.codes.add('again');
    yield* t3.disconnect;

    const { isOffered, findT3, connectT3, holdBack } = yield* holdingBack(t3);
    const { goOn } = yield* holdBack;

    yield* connectT3({ code: 'again' });
    yield* findT3({ repositories: [] });
    expect(isOffered(shed)).toBe(true);

    expect((yield* goOn).state).toBe('off');
    expect(isOffered(shed)).toBe(true);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.live('forgets a folder that another window finds while disconnecting fails', () =>
  Effect.gen(function* () {
    const { t3, server, shed } = yield* start;

    server.computers = [{ name: 'desktop', projects: [{ id: 'two', folder: shed }], threads: [] }];

    const { isOffered, findT3, disconnectT3 } = answersFor({
      ...t3,
      disconnect: Effect.suspend(() =>
        findT3({ repositories: [] }).pipe(
          Effect.provide(platform),
          Effect.andThen(t3.disconnect),
          Effect.andThen(new ReviewError({ message: 'T3 still has the sign-in.' })),
        ),
      ),
    });

    yield* Effect.flip(disconnectT3());
    expect(isOffered(shed)).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
