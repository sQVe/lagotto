import { rename } from 'node:fs/promises';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem, Layer, Schedule } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Socket } from 'effect/socket';
import { expect } from 'vitest';

import { host } from '../src/app/host.ts';
import { clientProtocol, messageSocket } from '../src/app/transport.ts';
import { savedChoices } from '../src/core/choices/file.ts';
import type { Folders } from '../src/core/choices/file.ts';
import { Reviews } from '../src/core/review.ts';
import type { ListedBranches } from '../src/core/review.ts';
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
const connectTo = Effect.fn('connectTo')(function* (root: string, folders?: Folders) {
  const connect = yield* host(root, folders ?? (yield* makeFolders));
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

/** A repository with a program that Git starts when it looks for changes. It leaves a file behind. */
const makeWatched = Effect.fn('makeWatched')(function* (folder: string, ran: string) {
  const files = yield* FileSystem.FileSystem;

  yield* files.makeDirectory(folder);
  yield* runGit(folder, ['init', '-qb', 'main']);
  yield* commitFile(folder, 'secret.txt');
  yield* files.writeFileString(folder + '/watch.sh', '#!/bin/sh\ntouch "' + ran + '"\n');
  yield* files.chmod(folder + '/watch.sh', 0o755);
  yield* runGit(folder, ['config', 'core.fsmonitor', folder + '/watch.sh']);
});

/** Puts a script before Git until the test ends. It can use `$*`, and Git runs after it. */
const beforeGit = Effect.fn('beforeGit')(function* (outside: string, script: string) {
  const files = yield* FileSystem.FileSystem;
  const path = process.env.PATH ?? '';
  const pass = "PATH='" + path + '\' exec git "$@"';

  yield* files.makeDirectory(outside + '/bin');
  yield* files.writeFileString(outside + '/bin/git', ['#!/bin/sh', script, pass, ''].join('\n'));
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
});

const foldersIn = ({ branches }: typeof ListedBranches.Type) =>
  branches.map(({ folder }) => folder).toSorted();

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
    const { branches, now } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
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

    yield* makeWatched(other, outside + '/ran');
    yield* client.readReview({});

    const error = yield* Effect.flip(client.readReview({ folder: other }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + other + ' any more.' });
    expect(yield* files.exists(outside + '/ran')).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never looks for changes in another repository that took the place of a worktree', () =>
  Effect.gen(function* () {
    const { files, outside, root, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');

    yield* client.readReview({});
    yield* client.readReview({ folder: topic });
    yield* files.remove(topic, { recursive: true });
    yield* makeWatched(topic, outside + '/ran');

    const error = yield* Effect.flip(client.readReview({ folder: topic }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + topic + ' any more.' });
    // Git itself still lists the folder.
    expect(foldersIn(yield* client.findBranches({}))).toEqual([root]);
    expect(yield* files.exists(outside + '/ran')).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never looks for changes in a repository whose name cannot be read', () =>
  Effect.gen(function* () {
    const { files, outside, root, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');
    // It is not UTF-8.
    const moved = Buffer.concat([Buffer.from(outside + '/moved'), Buffer.of(0xff)]);

    yield* client.readReview({});
    yield* client.readReview({ folder: topic });
    yield* files.remove(topic, { recursive: true });
    yield* makeWatched(topic, outside + '/ran');
    yield* Effect.promise(() => rename(topic + '/.git', moved));
    yield* files.writeFile(topic + '/.git', Buffer.concat([Buffer.from('gitdir: '), moved]));

    const error = yield* Effect.flip(client.readReview({ folder: topic }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + topic + ' any more.' });
    expect(foldersIn(yield* client.findBranches({}))).toEqual([root]);
    expect(yield* files.exists(outside + '/ran')).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never looks for changes in another repository that took the place of the first', () =>
  Effect.gen(function* () {
    const { files, outside, root, client } = yield* start;

    yield* client.readReview({});
    yield* files.remove(root, { recursive: true });
    yield* makeWatched(root, outside + '/ran');
    // With its Git folder in the same place, it would count as the same repository.
    yield* files.rename(root + '/.git', outside + '/moved.git');
    yield* files.writeFileString(root + '/.git', 'gitdir: ' + outside + '/moved.git\n');

    const error = yield* Effect.flip(client.readReview({}));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + root + ' any more.' });
    expect(yield* files.exists(outside + '/ran')).toBe(false);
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

    const { branches } = yield* client.findBranches({});
    expect(branches.map(({ folder }) => folder)).toEqual([root]);

    const error = yield* Effect.flip(client.readReview({ folder: left }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + left + ' any more.' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('loads the same worktree again when Git cannot list them', () =>
  Effect.gen(function* () {
    const { outside, root, client } = yield* start;

    yield* beforeGit(outside, 'case "$*" in *"worktree list"*) exit 129;; esac');
    yield* client.readReview({});
    const error = yield* Effect.flip(client.findBranches({}));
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

    const { branches } = yield* client.findBranches({});
    expect(branches.map(({ folder }) => folder)).toEqual([root]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('lists a checkout whose Git folder is elsewhere by its own folder', () =>
  Effect.gen(function* () {
    const { root, client } = yield* start;

    yield* runGit(root, ['init', '-q', '--separate-git-dir', root + '.git']);
    yield* client.readReview({});

    const { branches } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
    expect(new Set(branches.map(({ remote }) => remote))).toEqual(new Set(['none']));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('knows after a restart when each branch was opened', () =>
  Effect.gen(function* () {
    const { root, addWorktree } = yield* start;
    const folders = yield* makeFolders;
    const topic = yield* addWorktree('topic', '-b', 'topic');
    const detached = yield* addWorktree('detached', '--detach');

    yield* addWorktree('never', '-b', 'never');

    const client = yield* connectTo(root, folders);

    const { now: before } = yield* client
      .readReview({})
      .pipe(Effect.andThen(client.findBranches({})));

    yield* client.readReview({ folder: topic });
    yield* client.readReview({ folder: detached });

    const findSeen = Effect.gen(function* () {
      const again = yield* connectTo(root, folders);

      yield* again.readReview({});
      const { branches } = yield* again.findBranches({});

      return new Map(branches.map(({ name, seen }) => [name, seen?.at]));
    });

    const seen = yield* findSeen.pipe(
      Effect.repeat({
        until: (found) => found.get('detached') !== undefined,
        schedule: Schedule.spaced('20 millis'),
      }),
      Effect.timeout('5 seconds'),
    );

    expect(seen.get('topic')).toBeGreaterThanOrEqual(before);
    expect(seen.get('detached')).toBeGreaterThanOrEqual(seen.get('topic') ?? Infinity);
    expect(seen.get('never')).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens the last worktree again when the page reloads, or the first when it is gone', () =>
  Effect.gen(function* () {
    const { files, root, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');

    yield* client.readReview({});
    yield* client.readReview({ folder: topic });

    const last = yield* client.readReview({});
    expect(last.review).toMatchObject({ folder: topic });

    yield* files.remove(topic, { recursive: true });

    const first = yield* client.readReview({});
    expect(first.review).toMatchObject({ folder: root });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says which branches changed since they were opened', () =>
  Effect.gen(function* () {
    const { files, root, client, addWorktree } = yield* start;
    const names = ['same', 'pulled', 'restored', 'deleted', 'edited', 'committed'] as const;

    for (const name of names) {
      const folder = yield* addWorktree(name, '-b', name);

      yield* commitFile(folder, name + '.txt');
    }

    const folderOf = (name: (typeof names)[number]) => root.replace(/main$/u, name);

    const editIn = (name: (typeof names)[number], text: string) =>
      files.writeFileString(folderOf(name) + '/first.txt', text);

    yield* editIn('restored', 'Edited.\n');
    yield* editIn('same', 'Edited.\n');
    // Git lists new files last, until they are staged.
    yield* files.writeFileString(folderOf('same') + '/a.txt', 'New.\n');
    yield* files.remove(folderOf('deleted') + '/first.txt');
    yield* files.writeFileString(root + '/.git/info/exclude', '*.log\n');

    yield* client.readReview({});

    for (const name of names) {
      yield* client.readReview({ folder: folderOf(name) });
    }

    const findChanged = Effect.map(client.findBranches({}), ({ branches }) =>
      branches.flatMap(({ name, seen }) => (seen?.isOutdated === true ? [name] : [])),
    );

    yield* client.findBranches({}).pipe(
      Effect.repeat({
        until: ({ branches }) => branches.every(({ seen }) => seen !== undefined),
        schedule: Schedule.spaced('20 millis'),
      }),
      Effect.timeout('5 seconds'),
    );

    expect(yield* findChanged).toEqual([]);

    yield* files.writeFileString(folderOf('pulled') + '/theirs.txt', 'Theirs.\n');
    yield* runGit(folderOf('pulled'), ['add', '.']);

    yield* runGit(folderOf('pulled'), ['commit', '-qm', 'theirs'], {
      GIT_COMMITTER_DATE: '2001-01-01T00:00:00Z',
    });

    yield* runGit(folderOf('restored'), ['checkout', '-q', '--', 'first.txt']);
    yield* runGit(folderOf('same'), ['add', '.']);
    yield* files.writeFileString(folderOf('deleted') + '/build.log', 'Built.\n');
    yield* editIn('edited', 'Edited.\n');
    yield* commitFile(folderOf('committed'), 'more.txt');

    expect((yield* findChanged).toSorted()).toEqual(['committed', 'edited', 'pulled', 'restored']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says why the last worktree cannot be read, and opens the first after that', () =>
  Effect.gen(function* () {
    const { root, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');

    yield* client.readReview({});
    yield* client.readReview({ folder: topic });
    yield* runGit(topic, ['switch', '-q', '--orphan', 'alone']);
    yield* commitFile(topic, 'alone.txt');

    const error = yield* Effect.flip(client.readReview({}));
    expect(error).toMatchObject({ message: 'No common base found with main.' });

    const { review } = yield* client.readReview({});
    expect(review).toMatchObject({ folder: root });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never opens the repository around the first worktree when the page reloads', () =>
  Effect.gen(function* () {
    const { files, outside, root } = yield* start;
    const inner = root + '/inner';

    yield* runGit(root, ['clone', '-q', root, outside + '/other']);
    yield* runGit(outside + '/other', ['worktree', 'add', '-q', '-b', 'inner', inner]);

    const client = yield* connectTo(inner);

    yield* client.readReview({});
    yield* files.remove(inner + '/.git');

    const error = yield* Effect.flip(client.readReview({}));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + inner + ' any more.' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts the comments of each branch, also in a worktree without one', () =>
  Effect.gen(function* () {
    const { root, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');
    const detached = yield* addWorktree('detached', '--detach');

    const write = (id: string, text: string) =>
      client.saveComments({ comments: [{ kind: 'review', id, text }] });

    yield* client.readReview({});
    yield* client.readReview({ folder: topic });
    yield* write('a', 'Good split.');
    yield* write('b', 'Rename it.');

    yield* client.saveComments({
      comments: [{ kind: 'review', id: 'b', before: 'Rename it.', text: '' }],
    });

    yield* client.readReview({ folder: detached });
    yield* write('c', 'Try again.');
    yield* write('d', 'And here.');

    const { branches } = yield* client.findBranches({});

    expect(Object.fromEntries(branches.map(({ folder, comments }) => [folder, comments]))).toEqual({
      [root]: 0,
      [topic]: 1,
      [detached]: 2,
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('knows the comments and the last visit of a branch whose name is not UTF-8', () =>
  Effect.gen(function* () {
    const { files, client, addWorktree } = yield* start;
    const old = yield* addWorktree('old', '-b', 'cafe');

    const head =
      (yield* files.readFileString(old + '/.git')).replace('gitdir: ', '').trim() + '/HEAD';

    const name = Buffer.from('refs/heads/caf\u00e9', 'latin1');
    const commit = yield* runGit(old, ['rev-parse', 'HEAD']);
    const refs = Buffer.concat([Buffer.from(commit + ' '), name, Buffer.from('\n')]);

    yield* files.writeFile(old + '/../main/.git/packed-refs', refs);
    yield* files.writeFile(head, Buffer.concat([Buffer.from('ref: '), name, Buffer.from('\n')]));

    yield* client.readReview({});
    yield* client.readReview({ folder: old });
    yield* client.saveComments({ comments: [{ kind: 'review', id: 'a', text: 'Why?' }] });

    const found = yield* client.findBranches({}).pipe(
      Effect.map(({ branches }) => branches.find(({ folder }) => folder === old)),
      Effect.repeat({
        until: (branch) => branch?.seen !== undefined,
        schedule: Schedule.spaced('20 millis'),
      }),
      Effect.timeout('4 seconds'),
    );

    expect(found).toMatchObject({ comments: 1, seen: { isOutdated: false } });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts the files of a branch that are left to view', () =>
  Effect.gen(function* () {
    const { files, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');

    for (const name of ['a.ts', 'b.ts', 'c.ts', 'd.lock']) {
      yield* commitFile(topic, name);
    }

    yield* client.readReview({});

    const { review } = yield* client.readReview({ folder: topic });
    const indexOf = (path: string) => review.files.findIndex((file) => file.path === path);

    expect(yield* client.countLeft({ folder: topic })).toBe(4);

    yield* client.saveChoices({ changes: { hide: '*.lock' } });

    yield* client.saveMarks({
      marks: [{ index: indexOf('a.ts'), viewed: true }],
      places: [{ index: indexOf('b.ts'), place: 'cleared' }],
    });

    expect(yield* client.countLeft({ folder: topic })).toBe(1);

    yield* files.writeFileString(topic + '/a.ts', 'changed\n');
    yield* files.writeFileString(topic + '/b.ts', 'changed\n');
    expect(yield* client.countLeft({ folder: topic })).toBe(3);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts nothing in a folder that Git does not list', () =>
  Effect.gen(function* () {
    const { files, client } = yield* start;
    const other = yield* files.realPath(yield* files.makeTempDirectoryScoped());

    yield* runGit(other, ['init', '-q', '-b', 'main']);
    yield* commitFile(other, 'a.ts');
    yield* client.readReview({});

    const error = yield* Effect.flip(client.countLeft({ folder: other }));
    expect(error).toMatchObject({ message: 'There is no worktree in ' + other + ' any more.' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('runs Git in no other worktree to count the files left in one', () =>
  Effect.gen(function* () {
    const { files, outside, client, addWorktree } = yield* start;
    const topic = yield* addWorktree('topic', '-b', 'topic');
    const other = yield* addWorktree('other', '-b', 'other');

    yield* client.readReview({});
    yield* beforeGit(outside, 'echo "$*" >> "' + outside + '/ran"');
    expect(yield* client.countLeft({ folder: topic })).toBe(0);

    const ran = yield* files.readFileString(outside + '/ran');
    expect(ran).toContain('-C ' + topic + ' ');
    expect(ran).not.toContain('-C ' + other + ' ');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts the files left of a branch against the base that the reader chose for it', () =>
  Effect.gen(function* () {
    const { outside, root, client, addWorktree } = yield* start;
    const parent = yield* addWorktree('parent', '-b', 'parent');

    yield* commitFile(parent, 'parent.txt');
    yield* runGit(parent, ['worktree', 'add', '-qb', 'child', outside + '/child']);

    const child = outside + '/child';

    yield* commitFile(child, 'child.txt');
    yield* client.readReview({});
    expect(yield* client.countLeft({ folder: child })).toBe(2);

    const base = { repository: root + '/.git', branch: 'child', name: 'parent' };
    const { review } = yield* client.readReview({ folder: child, base });

    expect(review).toMatchObject({ base: 'parent', files: [{ path: 'child.txt' }] });
    expect(yield* client.countLeft({ folder: child })).toBe(1);
    yield* client.readReview({});
    expect(yield* client.countLeft({ folder: child })).toBe(1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

/** Two repositories that were opened before, and a connection to a host that starts in the first. */
const startTwo = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const folders = yield* makeFolders;
  const around = yield* files.realPath(yield* files.makeTempDirectoryScoped());

  for (const name of ['here', 'there', 'unknown']) {
    const root = around + '/' + name;

    yield* files.makeDirectory(root);
    yield* runGit(root, ['init', '-q', '-b', 'main']);
    yield* commitFile(root, 'base.ts');
    yield* runGit(root, ['worktree', 'add', '-q', '-b', name + '-topic', root + '-topic']);
    yield* commitFile(root + '-topic', 'new.ts');
  }

  const [here, there, unknown] = [around + '/here', around + '/there', around + '/unknown'];

  yield* savedChoices(folders).remember(there + '/.git');

  const client = yield* connectTo(here, folders);

  return { files, here, there, unknown, client };
});

it.live('opens a branch of another repository that was opened before', () =>
  Effect.gen(function* () {
    const { files, here, there, client } = yield* startTwo;
    const topic = there + '-topic';

    yield* client.readReview({});

    const own = yield* client.findBranches({});
    const others = yield* client.findBranches({ repository: there + '/.git' });

    expect(foldersIn(own)).toEqual([here, here + '-topic']);
    expect(foldersIn(others)).toEqual([there, topic]);
    expect(yield* client.countLeft({ folder: topic })).toBe(1);

    const { review } = yield* client.readReview({ folder: topic });
    expect(review).toMatchObject({ folder: topic, branch: 'there-topic' });

    const { repositories } = yield* client.readChoices();
    expect(repositories.find(({ current }) => current)).toMatchObject({ name: 'there' });
    expect(foldersIn(yield* client.findBranches({}))).toEqual([there, topic]);

    // A page that reloads names no worktree.
    expect((yield* client.readReview({})).review.folder).toBe(topic);
    yield* files.remove(topic, { recursive: true });
    expect((yield* client.readReview({})).review.folder).toBe(here);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('reads no repository that was never opened', () =>
  Effect.gen(function* () {
    const { unknown, client } = yield* startTwo;

    yield* client.readReview({});

    const refused = yield* Effect.flip(client.findBranches({ repository: unknown + '/.git' }));
    expect(refused).toMatchObject({ message: 'This project is not in Lagotto.' });

    // The page can name any repository in a choice.
    yield* client.saveChoices({ changes: { elsewhere: { [unknown + '/.git']: '*.lock' } } });
    const still = yield* Effect.flip(client.findBranches({ repository: unknown + '/.git' }));
    expect(still).toMatchObject({ message: 'This project is not in Lagotto.' });

    const gone = yield* Effect.flip(client.readReview({ folder: unknown + '-topic' }));

    expect(gone).toMatchObject({
      message: 'There is no worktree in ' + unknown + '-topic any more.',
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('lists a submodule of another repository that was opened before', () =>
  Effect.gen(function* () {
    const { files, here, there } = yield* startTwo;
    const folders = yield* makeFolders;
    const allowed = ['-c', 'protocol.file.allow=always'];

    yield* runGit(there, [...allowed, 'submodule', '--quiet', 'add', here, 'inner']);
    yield* files.writeFileString(there + '/inner/new.ts', 'Edited.\n');
    yield* savedChoices(folders).remember(there + '/.git/modules/inner');

    const client = yield* connectTo(here, folders);

    yield* client.readReview({});

    const found = yield* client.findBranches({ repository: there + '/.git/modules/inner' });
    expect(found.branches).toMatchObject([{ folder: there + '/inner', isEdited: true }]);
    expect((yield* client.readReview({ folder: there + '/inner' })).review.files).toHaveLength(1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens a worktree in a folder that another repository had before', () =>
  Effect.gen(function* () {
    const { here, there, client } = yield* startTwo;
    const topic = here + '-topic';

    yield* client.readReview({});
    yield* client.readReview({ folder: topic });
    yield* client.readReview({ folder: here });
    yield* runGit(here, ['worktree', 'remove', topic]);
    yield* runGit(there, ['worktree', 'add', '-q', '-b', 'moved', topic, 'there-topic']);
    yield* client.findBranches({ repository: there + '/.git' });

    const base = { repository: here + '/.git', branch: 'moved', name: 'there-topic' };
    const { review } = yield* client.readReview({ folder: topic, base });

    // The base was picked for the repository that was there before.
    expect(review).toMatchObject({ branch: 'moved', repository: there + '/.git', base: 'main' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('gives no comments of one review to another', () =>
  Effect.gen(function* () {
    const { here, client } = yield* startTwo;

    yield* client.readReview({});
    yield* client.saveComments({ comments: [{ kind: 'review', id: 'a', text: 'Why?' }] });

    const other = yield* client.readReview({ folder: here + '-topic' });
    expect(other.comments).toEqual({ shown: [] });

    const back = yield* client.readReview({ folder: here });
    expect(back.comments.shown).toMatchObject([{ id: 'a', text: 'Why?' }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says in which repository the reader was before', () =>
  Effect.gen(function* () {
    const { there, client } = yield* startTwo;

    yield* client.readReview({ folder: there + '-topic' }).pipe(Effect.ignore);
    yield* client.readReview({});
    expect(yield* client.findBranches({})).not.toHaveProperty('before');

    yield* client.findBranches({ repository: there + '/.git' });
    yield* client.readReview({ folder: there + '-topic' });
    yield* client.readReview({ folder: there });

    // The visit is saved after the review is read.
    const found = yield* client.findBranches({}).pipe(
      Effect.repeat({
        until: ({ branches }) => branches.every(({ seen }) => seen !== undefined),
        schedule: Schedule.spaced('20 millis'),
      }),
      Effect.timeout('4 seconds'),
    );

    expect(found).toMatchObject({ before: there + '/.git' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the comparison unknown without a default branch', () =>
  Effect.gen(function* () {
    const { root, client, addWorktree } = yield* start;
    yield* client.readReview({});
    yield* addWorktree('detached', '--detach');
    yield* runGit(root, ['branch', '-m', 'other']);

    const { branches } = yield* client.findBranches({});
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

    const { branches } = yield* client.findBranches({});
    expect(branches.map(({ folder }) => folder)).toEqual([inner]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('reopens a checkout with a separate Git directory from another host', () =>
  Effect.gen(function* () {
    const { root, outside } = yield* start;
    const folders = yield* makeFolders;
    const repository = outside + '/metadata';
    const other = outside + '/other';

    yield* runGit(root, ['init', '-q', '--separate-git-dir', repository]);
    yield* runGit(root, ['clone', '-q', root, other]);
    const first = yield* connectTo(root, folders);
    yield* first.readReview({});
    yield* savedChoices(folders).remember(repository);
    const second = yield* connectTo(other, folders);

    yield* second.readReview({});
    const listed = yield* second.findBranches({ repository });
    expect(foldersIn(listed)).toEqual([root]);
    expect((yield* second.readReview({ folder: root })).review.repository).toBe(repository);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
