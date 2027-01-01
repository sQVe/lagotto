import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Layer } from 'effect';
import { Socket } from 'effect/socket';

import { createFixture } from '../scripts/fixture.ts';
import { host } from '../src/app/host.ts';
import { clientProtocol, messageSocket } from '../src/app/transport.ts';
import { Connections } from '../src/ui/reload/connections.ts';
import { readWithEdits } from '../src/ui/ReviewView/host.ts';
import { runGit } from './runGit.ts';

const prepare = Effect.fn('prepare')(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const folder = yield* files.makeTempDirectoryScoped();
  yield* createFixture(root);
  const connect = yield* host(root, { data: folder + '/data', config: folder + '/config' });

  const socket = Layer.effect(
    Socket.Socket,
    Effect.suspend(() => {
      const channel = new MessageChannel();
      connect(messageSocket(channel.port2));

      return messageSocket(channel.port1);
    }),
  );

  const context = yield* Layer.build(Connections.layer(clientProtocol.pipe(Layer.provide(socket))));

  return { files, root, connections: yield* Connections.pipe(Effect.provideContext(context)) };
});

it.live('says at once why a newer version cannot be read, and keeps the older one', () =>
  Effect.gen(function* () {
    const { files, root, connections } = yield* prepare();
    yield* connections.open(0, (client) => client.readReview({}));
    yield* connections.use(0);
    yield* files.rename(root + '/.git', root + '/.moved');

    const error = yield* connections
      .open(1, (client) => client.readReview({}))
      .pipe(Effect.flip, Effect.timeout('5 seconds'));

    expect(error).toMatchObject({ message: 'This path is not a Git repository.' });

    const client = yield* connections.current;
    expect(yield* client.readPage({ index: 0 })).toBeDefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('reads a newer version while the older one stays as it was', () =>
  Effect.gen(function* () {
    const { files, root, connections } = yield* prepare();
    const { review } = yield* connections.open(0, (client) => client.readReview({}));
    yield* connections.use(0);

    const index = review.files.findIndex(({ path }) => path === 'long.txt');
    const page = { index: review.files[index]?.first ?? -1 };
    const older = yield* connections.current;
    const before = yield* older.readPage(page);

    yield* files.writeFileString(root + '/long.txt', 'All of it is new.\n');
    yield* files.writeFileString(root + '/0.txt', 'Added since.\n');

    const newer = yield* connections.open(1, (client) => client.readReview({}));
    const added = newer.review.files.findIndex(({ path }) => path === '0.txt');
    const own = newer.review.files.find(({ path }) => path === 'long.txt');

    expect(review.files.some(({ path }) => path === '0.txt')).toBe(false);
    expect(added).toBeGreaterThanOrEqual(0);
    expect(yield* older.readPage(page)).toEqual(before);

    yield* connections.use(1);
    const client = yield* connections.current;
    const after = yield* client.readPage({ index: own?.first ?? -1 });

    expect(JSON.stringify(after)).toContain('All of it is new.');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  'loads newer changes with the edits among them, or only the whole branch without any',
  () =>
    Effect.gen(function* () {
      const { files, root, connections } = yield* prepare();

      const { review } = yield* connections.open(0, (client) => client.readReview({}));
      yield* connections.use(0);

      const asked = { folder: review.folder };

      const read = (version: number, other: { branch?: string; base?: string } = {}) =>
        readWithEdits(
          connections,
          version,
          { branch: review.branch, base: review.base, ...other },
          asked,
        );

      const without = yield* read(1);
      yield* connections.use(1);
      expect(without).toMatchObject({ review: { files: review.files } });
      expect(without).not.toHaveProperty('edits');

      yield* files.writeFileString(root + '/0.txt', 'Added since.\n');
      const among = yield* read(2);
      yield* connections.use(2);

      expect(among).toMatchObject({
        edits: { found: { edits: 1 }, review: { files: [{ path: '0.txt' }] } },
      });

      const client = yield* connections.current;
      expect(JSON.stringify(yield* client.readPage({ index: 0 }))).toContain('Added since.');

      expect(yield* read(3, { branch: 'other' })).not.toHaveProperty('edits');
      expect(yield* read(4, { base: 'other' })).not.toHaveProperty('edits');
      yield* connections.use(4);
      const whole = yield* connections.current;
      expect((yield* whole.findSince())?.edits).toBe(1);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live('shows the whole branch when the edits cannot be opened', () =>
  Effect.gen(function* () {
    const { files, root, connections } = yield* prepare();
    const { review } = yield* connections.open(0, (client) => client.readReview({}));
    yield* connections.use(0);
    yield* files.writeFileString(root + '/0.txt', 'Added since.\n');

    let opened = 0;

    const failing: Connections['Service'] = {
      ...connections,
      // The first view that opens is that of the edits.
      open: (version, read) =>
        connections.open(version, (client) => {
          const gone: typeof client = {
            ...client,
            showLoaded: ({ view }, options) => client.showLoaded({ id: 'gone', view }, options),
          };

          const used = opened++ === 0 ? gone : client;

          return read(used);
        }),
    };

    const { branch, base, folder } = review;
    const read = yield* readWithEdits(failing, 1, { branch, base }, { folder });
    yield* connections.use(1);

    expect(opened).toBe(2);
    expect(read).not.toHaveProperty('edits');
    expect(read.review.files.map(({ path }) => path)).toContain('0.txt');
    expect((yield* (yield* connections.current).findSince())?.edits).toBe(1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  'carries marks from the edits through both snapshots into a newer whole review',
  () =>
    Effect.gen(function* () {
      const { files, root, connections } = yield* prepare();
      yield* connections.open(0, (client) => client.readReview({}));
      yield* connections.use(0);
      yield* files.writeFileString(root + '/src/main.ts', 'First\nSecond\n');
      const whole = yield* connections.open(1, (client) => client.readReview({}));
      yield* connections.use(1);
      const { id } = whole.review;

      const edits = yield* connections.open(2, (client) =>
        client.showLoaded({ id, view: 'since' }),
      );

      yield* connections.use(2);
      const index = whole.review.files.findIndex((file) => file.path === 'src/main.ts');
      expect(edits.review.files.map((file) => file.path)).toEqual(['src/main.ts']);
      yield* files.writeFileString(root + '/src/main.ts', 'Inserted\nFirst\nSecond\n');
      const { session } = edits.review;

      if (session === undefined) {
        throw new Error('Missing session');
      }

      const previous = { id, session, files: [], edits: [0] };
      const next = yield* connections.open(3, (client) => client.readReview({ previous }));

      expect(next.marks.fromEdits).toEqual([
        {
          index: 0,
          lines: [
            [1, 1],
            [2, 2],
          ],
        },
      ]);

      expect(next.marks.carried).toEqual([
        {
          index,
          lines: [
            [1, 2],
            [2, 3],
          ],
        },
      ]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15000,
);

it.live('takes in what another computer pushed before it reads, and else says why', () =>
  Effect.gen(function* () {
    const { files, root, connections } = yield* prepare();
    const branch = yield* runGit(root, ['branch', '--show-current']);
    const top = yield* files.makeTempDirectoryScoped();
    const [origin, there] = [top + '/origin.git', top + '/there'];

    const push = Effect.fnUntraced(function* (text: string) {
      yield* files.writeFileString(there + '/pushed.txt', text);
      yield* runGit(there, ['add', '.']);
      yield* runGit(there, ['commit', '-qm', text]);
      yield* runGit(there, ['push', '-q', 'origin', branch]);

      return yield* runGit(there, ['rev-parse', 'HEAD']);
    });

    yield* runGit(root, ['stash', '-q', '--include-untracked']);
    yield* runGit(root, ['clone', '-q', '--bare', root, origin]);
    yield* runGit(top, ['clone', '-q', '-b', branch, origin, there]);
    yield* runGit(root, ['remote', 'add', 'origin', 'https://example.com/acme/shop.git']);

    yield* runGit(root, [
      'config',
      'url.' + origin + '.insteadOf',
      'https://example.com/acme/shop.git',
    ]);

    const pushed = { branch, remote: 'example.com/acme/shop' };
    const { review } = yield* connections.open(0, (client) => client.readReview({}));
    yield* connections.use(0);

    const client = yield* connections.current;
    expect(yield* client.findPushed(pushed)).toBeNull();

    const commit = yield* push('two');
    expect(yield* client.findPushed(pushed)).toBe(commit);

    const load = (version: number) =>
      connections.open(version, (next) => next.readReview({ folder: review.folder, pushed }));

    const newer = yield* load(1);
    expect(newer.review.files.map(({ path }) => path)).toContain('pushed.txt');
    expect(newer).not.toHaveProperty('notTaken');

    yield* files.writeFileString(root + '/own.txt', 'own');
    yield* push('three');

    const own = yield* load(2);
    expect(own.review.files.map(({ path }) => path)).toContain('own.txt');
    expect(own.notTaken).toContain('not committed');
    expect(yield* files.readFileString(root + '/pushed.txt')).toBe('two');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
