import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem, Layer } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Socket } from 'effect/socket';
import { expect } from 'vitest';

import { host } from '../src/app/host.ts';
import { clientProtocol, messageSocket } from '../src/app/transport.ts';
import { Reviews } from '../src/core/review.ts';
import { makeFolders } from './hosts/makeFolders.ts';
import { runGit } from './runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const commitFile = Effect.fn('commitFile')(function* (folder: string, name: string) {
  const files = yield* FileSystem.FileSystem;

  yield* files.writeFileString(folder + '/' + name, name + '\n');
  yield* runGit(folder, ['add', '.']);
  yield* runGit(folder, ['commit', '-qm', name]);
});

/** Starts a host in a folder, and connects to it. */
const connectTo = Effect.fn('connectTo')(function* (root: string) {
  const connect = yield* host(root, yield* makeFolders);
  const channel = new MessageChannel();

  connect(messageSocket(channel.port2));

  const socket = Layer.effect(Socket.Socket, messageSocket(channel.port1));
  const protocol = yield* Layer.build(clientProtocol.pipe(Layer.provide(socket)));

  return yield* RpcClient.make(Reviews).pipe(Effect.provideContext(protocol));
});

/** A repository on `main`, and a connection to a host that was started in it. */
const start = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const outside = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const root = outside + '/main';

  yield* files.makeDirectory(root);
  yield* runGit(root, ['init', '-qb', 'main']);
  yield* commitFile(root, 'first.txt');

  const client = yield* connectTo(root);

  const addWorktree = (name: string, ...args: string[]) =>
    runGit(root, ['worktree', 'add', '-q', ...args, outside + '/' + name]).pipe(
      Effect.as(outside + '/' + name),
    );

  return { files, outside, root, client, addWorktree };
});

it.live('lists each worktree with what it changes', () =>
  Effect.gen(function* () {
    const { files, root, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('folder of topic', '-b', 'feat/topic');
    const edited = yield* addWorktree('edited', '-b', 'edited');
    const detached = yield* addWorktree('detached', '--detach');

    yield* commitFile(topic, 'topic.txt');
    yield* files.writeFileString(edited + '/first.txt', 'Edited.\n');
    yield* files.utimes(edited + '/first.txt', new Date(5000), new Date(5000));
    yield* files.utimes(topic + '/topic.txt', new Date(5000), new Date(5000));

    yield* client.readReview({});
    const { branches, now } = yield* client.findBranches();
    const found = new Map(branches.map((branch) => [branch.folder, branch]));

    expect(new Set(found.keys())).toEqual(new Set([root, topic, edited, detached]));
    expect(found.get(root)).toMatchObject({ name: 'main', isAhead: false, isEdited: false });
    expect(found.get(topic)).toMatchObject({ name: 'feat/topic', isAhead: true, isEdited: false });
    expect(found.get(edited)).toMatchObject({ name: 'edited', isAhead: false, isEdited: true });
    expect(found.get(detached)).toMatchObject({ name: 'detached', isDetached: true });

    // A commit counts from when it was made, and an old edit does not make it older.
    const minute = 60_000;
    expect(Math.abs(now - (found.get(edited)?.changed ?? 0))).toBeLessThan(minute);
    expect(Math.abs(now - (found.get(detached)?.changed ?? 0))).toBeLessThan(minute);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('tells a new edit from an old commit', () =>
  Effect.gen(function* () {
    const { files, root, client } = yield* start;
    const later = new Date(4_000_000_000_000);

    yield* files.writeFileString(root + '/new.txt', 'New.\n');
    yield* files.utimes(root + '/new.txt', later, later);
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(branches).toMatchObject([{ folder: root, isEdited: true, changed: later.getTime() }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says which branches are gone from the remote', () =>
  Effect.gen(function* () {
    const { outside, root, client, addWorktree } = yield* start;

    yield* runGit(root, ['clone', '-q', '--bare', root, outside + '/remote.git']);
    yield* runGit(root, ['remote', 'add', 'origin', outside + '/remote.git']);

    for (const name of ['kept', 'merged']) {
      yield* runGit(yield* addWorktree(name, '-b', name), ['push', '-qu', 'origin', name]);
    }

    yield* runGit(outside + '/remote.git', ['branch', '-D', 'merged']);
    yield* runGit(root, ['fetch', '-q', '--prune']);
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    const remotes = Object.fromEntries(branches.map(({ name, remote }) => [name, remote]));
    expect(remotes).toEqual({ main: 'none', kept: 'there', merged: 'deleted' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves out a worktree whose folder is gone', () =>
  Effect.gen(function* () {
    const { files, root, client, addWorktree } = yield* start;
    const gone = yield* addWorktree('gone', '-b', 'gone');

    yield* files.remove(gone, { recursive: true });
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(branches.map(({ folder }) => folder)).toEqual([root]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens another worktree, and loads that one again', () =>
  Effect.gen(function* () {
    const { root, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');

    yield* commitFile(topic, 'topic.txt');

    const first = yield* client.readReview({});
    expect(first.review).toMatchObject({ folder: root, branch: 'main', files: [] });

    const opened = yield* client.readReview({ folder: topic });
    expect(opened.review).toMatchObject({ folder: topic, branch: 'topic' });
    expect(opened.review.files.map(({ path }) => path)).toEqual(['topic.txt']);

    const back = yield* client.readReview({ folder: root });
    expect(back.review).toMatchObject({ folder: root, branch: 'main', files: [] });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('refuses a folder that is not a worktree of the repository', () =>
  Effect.gen(function* () {
    const { files, outside, client } = yield* start;
    const other = outside + '/other';

    yield* files.makeDirectory(other);
    yield* runGit(other, ['init', '-qb', 'main']);
    yield* commitFile(other, 'secret.txt');
    yield* client.readReview({});

    const error = yield* Effect.flip(client.readReview({ folder: other }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + other + ' any more.' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says that a worktree is gone, also when it was open before', () =>
  Effect.gen(function* () {
    const { files, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');

    yield* client.readReview({});
    yield* client.readReview({ folder: topic });
    yield* files.remove(topic, { recursive: true });

    const error = yield* Effect.flip(client.readReview({ folder: topic }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + topic + ' any more.' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never opens the repository around a worktree that is half deleted', () =>
  Effect.gen(function* () {
    const { files, outside, root, client } = yield* start;
    const around = outside + '/around';
    const left = around + '/left';

    yield* files.makeDirectory(around);
    yield* runGit(around, ['init', '-qb', 'main']);
    yield* commitFile(around, 'private.txt');
    yield* runGit(root, ['worktree', 'add', '-qb', 'left', left]);
    yield* client.readReview({});
    yield* client.readReview({ folder: left });
    yield* files.remove(left + '/.git');

    const { branches } = yield* client.findBranches();
    expect(branches.map(({ folder }) => folder)).toEqual([root]);

    const error = yield* Effect.flip(client.readReview({ folder: left }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + left + ' any more.' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('loads the same worktree again when Git cannot list them', () =>
  Effect.gen(function* () {
    const { files, outside, root, client } = yield* start;
    const path = process.env.PATH ?? '';
    const refuse = 'case "$*" in *"worktree list"*) exit 129;; esac';
    const pass = "PATH='" + path + '\' exec git "$@"';

    yield* files.makeDirectory(outside + '/bin');
    yield* files.writeFileString(outside + '/bin/git', ['#!/bin/sh', refuse, pass, ''].join('\n'));
    yield* files.chmod(outside + '/bin/git', 0o755);

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        process.env.PATH = outside + '/bin:' + path;
      }),
      () =>
        Effect.sync(() => {
          process.env.PATH = path;
        }),
    );

    yield* client.readReview({});
    const error = yield* Effect.flip(client.findBranches());
    expect(error).toMatchObject({ message: 'Git could not list the worktrees.' });

    const { review } = yield* client.readReview({ folder: root });
    expect(review).toMatchObject({ folder: root });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves out a half deleted worktree that is locked', () =>
  Effect.gen(function* () {
    const { files, root, client, addWorktree } = yield* start;
    const left = yield* addWorktree('main/left', '-b', 'left');

    yield* runGit(root, ['worktree', 'lock', left]);
    yield* files.remove(left + '/.git');
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(branches.map(({ folder }) => folder)).toEqual([root]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('lists a checkout whose Git folder is elsewhere by its own folder', () =>
  Effect.gen(function* () {
    const { root, client } = yield* start;

    yield* runGit(root, ['init', '-q', '--separate-git-dir', root + '.git']);
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(branches).toMatchObject([{ folder: root, name: 'main', isEdited: false }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('works around a bare repository that Git only opens by name', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const { outside, root } = yield* start;
    const shared = outside + '/shared.git';
    const settings = outside + '/settings';

    yield* runGit(root, ['clone', '-q', '--bare', root, shared]);
    yield* runGit(shared, ['worktree', 'add', '-qb', 'one', outside + '/one']);
    yield* runGit(shared, ['worktree', 'add', '-qb', 'two', outside + '/two']);
    yield* files.writeFileString(settings, '[safe]\n\tbareRepository = explicit\n');

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        process.env.GIT_CONFIG_GLOBAL = settings;
      }),
      () =>
        Effect.sync(() => {
          process.env.GIT_CONFIG_GLOBAL = '/dev/null';
        }),
    );

    const client = yield* connectTo(outside + '/one');

    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(new Set(branches.map(({ name }) => name))).toEqual(new Set(['one', 'two']));

    const { review } = yield* client.readReview({ folder: outside + '/two' });
    expect(review).toMatchObject({ branch: 'two' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts the commits of a worktree without a branch', () =>
  Effect.gen(function* () {
    const { client, addWorktree } = yield* start;
    const detached = yield* addWorktree('detached', '--detach');

    yield* commitFile(detached, 'own.txt');
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(branches.find(({ folder }) => folder === detached)).toMatchObject({ isAhead: true });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('takes the time of an edit inside a new folder, and of a deleted file', () =>
  Effect.gen(function* () {
    const { files, root, client, addWorktree } = yield* start;
    const removed = yield* addWorktree('removed', '-b', 'removed');
    const later = new Date(4_000_000_000_000);

    yield* files.makeDirectory(root + '/new');
    yield* files.writeFileString(root + '/new/file.txt', 'New.\n');
    yield* files.utimes(root + '/new/file.txt', later, later);
    yield* files.remove(removed + '/first.txt');
    yield* files.utimes(removed, later, later);
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(branches.map(({ changed }) => changed)).toEqual([later.getTime(), later.getTime()]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('knows a branch that follows another one from one that is pushed', () =>
  Effect.gen(function* () {
    const { outside, root, client, addWorktree } = yield* start;

    yield* runGit(root, ['clone', '-q', '--bare', root, outside + '/remote.git']);
    yield* runGit(root, ['remote', 'add', 'origin', outside + '/remote.git']);
    yield* runGit(root, ['fetch', '-q']);
    yield* runGit(root, ['remote', 'set-head', 'origin', 'main']);
    yield* runGit(yield* addWorktree('fresh', '-b', 'fresh'), ['branch', '-qu', 'origin/main']);

    const child = yield* addWorktree('child', '-b', 'child');

    yield* runGit(child, ['config', 'branch.child.remote', '.']);
    yield* runGit(child, ['config', 'branch.child.merge', 'refs/heads/gone']);
    yield* client.readReview({});

    const { branches } = yield* client.findBranches();
    expect(new Set(branches.map(({ remote }) => remote))).toEqual(new Set(['none']));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the comparison unknown without a default branch', () =>
  Effect.gen(function* () {
    const { root, client, addWorktree } = yield* start;
    yield* client.readReview({});
    yield* addWorktree('detached', '--detach');
    yield* runGit(root, ['branch', '-m', 'other']);

    const { branches } = yield* client.findBranches();
    expect(branches.map(({ isAhead }) => isAhead)).toEqual([null, null]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('lists the checkout of a submodule after another worktree of it was deleted', () =>
  Effect.gen(function* () {
    const { files, outside, root } = yield* start;
    const inner = root + '/inner';
    const gone = outside + '/gone';

    yield* runGit(root, ['-c', 'protocol.file.allow=always', 'submodule', 'add', root, 'inner']);
    yield* runGit(inner, ['worktree', 'add', '-qb', 'gone', gone]);

    const client = yield* connectTo(gone);

    yield* client.readReview({});
    yield* files.remove(gone, { recursive: true });
    yield* runGit(inner, ['worktree', 'prune']);

    const { branches } = yield* client.findBranches();
    expect(branches.map(({ folder }) => folder)).toEqual([inner]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
