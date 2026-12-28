import { basename } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Deferred, Effect, Exit, FileSystem, Layer, Schedule, Scope } from 'effect';
import { RpcClient } from 'effect/rpc';
import { Socket } from 'effect/socket';
import { describe, expect } from 'vitest';
import { WebSocket } from 'ws';

import { createFixture } from '../scripts/fixture.ts';
import { serveBrowser } from '../src/app/browserHost.ts';
import { host } from '../src/app/host.ts';
import type { Connect } from '../src/app/host.ts';
import { clientProtocol, messageSocket } from '../src/app/transport.ts';
import { matchLimit, pageBatchLimit, Reviews } from '../src/core/review.ts';
import { makeFolders } from './hosts/makeFolders.ts';
import { runGit } from './runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const startBrowser = (connect: Connect) => serveBrowser(connect, 0, {});

/** Connects the way the desktop window or the browser page does. */
const connectAs = Effect.fn('connectAs')(function* (mode: string, connect: Connect) {
  if (mode === 'desktop') {
    const channel = new MessageChannel();

    connect(messageSocket(channel.port2));

    return yield* messageSocket(channel.port1);
  }

  const server = yield* startBrowser(connect);

  return yield* Socket.fromWebSocket(
    Effect.sync(() => new WebSocket(server.url + '/review', { origin: server.url })),
  );
});

for (const mode of ['desktop', 'browser']) {
  it.live(
    'reads the fixture over ' + mode,
    () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const root = yield* files.makeTempDirectoryScoped();
        yield* createFixture(root);
        const connections = yield* host(root, yield* makeFolders);
        const socket = yield* connectAs(mode, connections);
        const transport = Layer.succeed(Socket.Socket)(socket);
        const protocol = clientProtocol.pipe(Layer.provide(transport));

        const { review, marks, saved } = yield* Effect.gen(function* () {
          const client = yield* RpcClient.make(Reviews);
          yield* client.saveChoices({ changes: { grouping: 'kind' } });
          yield* client.saveChoices({ changes: { filesWidth: 320 } });

          const opened = yield* client.readReview({});

          yield* client.saveChoices({ changes: { hide: '*.snap' } });

          return { ...opened, saved: yield* client.readChoices() };
        }).pipe(Effect.provide(protocol));

        expect(marks).toEqual({ viewed: [], parts: [], changed: [], queue: [], cleared: [] });

        expect(saved).toEqual({
          repositories: [
            { folder: root + '/.git', name: basename(root), path: root, current: true },
          ],
          choices: {
            grouping: 'kind',
            rendered: true,
            layout: 'automatic',
            oneFile: false,
            wrap: true,
            hideWhitespace: true,
            sidebar: true,
            filesWidth: 320,
            hide: '*.snap',
            hideEverywhere: '',
            elsewhere: {},
            names: {},
            compareWith: {},
            font: '',
            textSize: 13,
            tabWidth: 4,
            syntaxTheme: 'lagotto',
            editor: '',
            commentKey: 'shiftEnter',
            letters: true,
          },
        });

        expect(review.branch).toBe('feature');
        expect(review.files).toHaveLength(5);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    15000,
  );
}

const makeClient = Effect.fn('makeClient')(function* (mode: string, connect: Connect) {
  const socket = yield* connectAs(mode, connect);
  const transport = Layer.succeed(Socket.Socket)(socket);
  const protocol = yield* Layer.build(clientProtocol.pipe(Layer.provide(transport)));

  return yield* RpcClient.make(Reviews).pipe(Effect.provide(protocol));
});

const prepareEditor = Effect.fn('prepareEditor')(function* (mode: string) {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const tools = yield* files.makeTempDirectoryScoped();
  const seen = tools + '/seen';
  const editor = tools + '/editor';

  yield* createFixture(root);
  yield* files.writeFileString(editor, `#!/bin/sh\nprintf '%s\\n' "$@" > '${seen}'\n`);
  yield* files.chmod(editor, 0o755);

  const connect = Effect.gen(function* () {
    return yield* makeClient(mode, yield* host(root, yield* makeFolders));
  });

  return { files, root, tools, seen, editor, connect };
});

it.live('marks and Review follow a file to its new name', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const folders = yield* makeFolders;
    const names = ['begun', 'viewed', 'waiting'];

    const write = (extra: string) =>
      Effect.forEach(names, (name) => {
        const lines = Array.from({ length: 40 }, (_, line) =>
          [name, line, line % 20 === 5 ? extra : ''].join(' '),
        );

        return files.writeFileString(root + '/' + name, lines.join('\n') + '\n');
      });

    yield* runGit(root, ['init', '-q', '-b', 'main']);
    yield* write('');
    yield* runGit(root, ['add', '-A']);
    yield* runGit(root, ['commit', '-qm', 'base']);
    yield* runGit(root, ['switch', '-qc', 'work']);
    yield* write('changed');
    yield* runGit(root, ['commit', '-qam', 'work']);

    const client = yield* makeClient('desktop', yield* host(root, folders));

    const read = Effect.gen(function* () {
      const { review, marks } = yield* client.readReview({});
      const name = (index: number) => review.files[index]?.path;

      return {
        at: (path: string) => review.files.findIndex((file) => file.path === path),
        marks: {
          viewed: marks.viewed.map(name),
          parts: marks.parts.map(({ index, left }) => [name(index), left]),
          changed: marks.changed.map(name),
          queue: marks.queue.map(({ index }) => name(index)),
        },
      };
    });

    const { at } = yield* read;
    const line = [[6, 6] as const];

    yield* client.saveMarks({
      marks: [
        { index: at('viewed'), viewed: true },
        { index: at('begun'), viewed: true, lines: { old: line, new: line } },
      ],
      places: [{ index: at('waiting'), place: 'review' }],
    });

    for (const name of names) {
      yield* runGit(root, ['mv', name, name + '2']);
    }

    const after = yield* read;

    expect(after.marks).toEqual({
      viewed: [],
      parts: [
        ['begun2', 2],
        ['viewed2', 0],
      ],
      changed: ['viewed2'],
      queue: ['viewed2', 'waiting2'],
    });

    yield* client.saveMarks({
      marks: [{ index: after.at('viewed2'), viewed: true }],
      places: [{ index: after.at('waiting2'), place: 'files' }],
    });

    expect((yield* read).marks).toEqual({
      viewed: ['viewed2'],
      parts: [['begun2', 2]],
      changed: [],
      queue: [],
    });

    yield* files.writeFileString(root + '/waiting', 'new\n');

    const other = yield* read;

    yield* client.saveMarks({ marks: [{ index: other.at('waiting'), viewed: true }] });

    yield* client.saveMarks({
      marks: [],
      places: [{ index: other.at('waiting2'), place: 'review' }],
    });

    // A new file with the old name keeps its own mark.
    expect((yield* read).marks).toMatchObject({
      viewed: ['viewed2', 'waiting'],
      queue: ['waiting2'],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

describe.each(['desktop', 'browser'])('the editor over %s', (mode) => {
  it.live('opens the file of the review at its line', () =>
    Effect.gen(function* () {
      const { files, root, seen, editor, connect } = yield* prepareEditor(mode);
      const client = yield* connect;
      const { review } = yield* client.readReview({});
      const index = review.files.findIndex(({ path }) => path === 'long.txt');

      yield* client.saveChoices({ changes: { editor: editor + ' +{line} {file}' } });
      yield* client.openInEditor({ index, line: 1200 });
      expect(yield* files.readFileString(seen)).toBe(`+1200\n${root}/long.txt\n`);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live('does not open before the review is read', () =>
    Effect.gen(function* () {
      const { editor, connect } = yield* prepareEditor(mode);
      const client = yield* connect;

      yield* client.saveChoices({ changes: { editor: editor + ' {file}' } });
      const error = yield* Effect.flip(client.openInEditor({ index: 0, line: 1 }));

      expect(error.message).toContain('Reload');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live('refuses a file that is not in the review', () =>
    Effect.gen(function* () {
      const { editor, connect } = yield* prepareEditor(mode);
      const client = yield* connect;

      yield* client.readReview({});
      yield* client.saveChoices({ changes: { editor: editor + ' {file}' } });
      const error = yield* Effect.flip(client.openInEditor({ index: -1, line: 1 }));

      expect(error.message).toBe('Unknown file.');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live('points to Settings without a command', () =>
    Effect.gen(function* () {
      const { connect } = yield* prepareEditor(mode);
      const client = yield* connect;

      yield* client.readReview({});
      const error = yield* Effect.flip(client.openInEditor({ index: 0, line: 1 }));

      expect(error.message).toContain('Settings');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live('never takes the command from lagotto.json', () =>
    Effect.gen(function* () {
      const { files, root, tools, seen, editor, connect } = yield* prepareEditor(mode);
      const base = tools + '/base';
      const text = JSON.stringify({ editor: editor + ' lagotto.json {file}' });

      yield* files.makeDirectory(base);
      yield* runGit(root, ['worktree', 'add', '--quiet', base, 'main']);
      yield* files.writeFileString(base + '/lagotto.json', text);
      yield* runGit(base, ['add', 'lagotto.json']);
      yield* runGit(base, ['commit', '--quiet', '-m', 'Choose an editor']);

      const client = yield* connect;
      const { review } = yield* client.readReview({});

      yield* Effect.exit(client.openInEditor({ index: 0, line: 1 }));
      expect(review.lagottoFile?.problem).toContain('editor');
      expect((yield* client.readChoices()).choices.editor).toBe('');
      expect(yield* files.exists(seen)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

it.live('rejects a WebSocket from another origin', () =>
  Effect.gen(function* () {
    const connect = yield* host('.', yield* makeFolders);
    const server = yield* startBrowser(connect);

    const status = yield* Effect.callback<number>((resume) => {
      const socket = new WebSocket(server.url + '/review', { origin: 'http://localhost:3000' });

      socket.on('unexpected-response', (_, response) => {
        response.resume();
        resume(Effect.succeed(response.statusCode ?? 0));
      });

      socket.on('open', () => {
        socket.close();
        resume(Effect.succeed(101));
      });
    });

    expect(status).toBe(403);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('retains the first browser request until the host starts reading', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const connect = yield* host(root, yield* makeFolders);

    const server = yield* startBrowser((socket) => {
      connect(Effect.delay(socket, '100 millis'));
    });

    const transport = Layer.effect(
      Socket.Socket,
      Socket.fromWebSocket(
        Effect.sync(() => new WebSocket(server.url + '/review', { origin: server.url })),
      ),
    );

    const protocol = clientProtocol.pipe(Layer.provide(transport));

    const error = yield* RpcClient.make(Reviews).pipe(
      Effect.flatMap((client) => Effect.flip(client.readReview({}))),
      Effect.provide(protocol),
      Effect.timeout('2 seconds'),
    );

    expect(error.message).toContain('not a Git repository');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('transfers the manifest before bounded patch pages', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const connect = yield* host(root, yield* makeFolders);
    const channel = new MessageChannel();
    connect(messageSocket(channel.port2));
    const transport = Layer.effect(Socket.Socket, messageSocket(channel.port1));
    const protocol = clientProtocol.pipe(Layer.provide(transport));

    yield* Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);
      const { review } = yield* client.readReview({});
      const index = review.files.findIndex((entry) => entry.path === 'README.md');
      expect(yield* client.readBase({ index })).toBe('# Example\n');
      expect(JSON.stringify(review)).not.toContain('Line 2000');
      const file = review.files.find((item) => item.path === 'long.txt');

      if (!file) {
        throw new Error('Missing fixture');
      }

      yield* files.writeFileString(root + '/long.txt', 'changed');
      const page = yield* client.readPage({ index: file.first + file.pages.length - 1 });
      expect(page).toContain('+Line 2000');
      expect(page).not.toContain('+Line 1\n');

      const batch = yield* client.readPages({
        indices: [file.first, -1, file.first + file.pages.length - 1],
      });

      const firstText = batch[0]?.ok === true ? batch[0].text : '';
      const failedMessage = batch[1]?.ok === false ? batch[1].message : '';

      expect(batch[0]?.ok).toBe(true);
      expect(firstText).toContain('+Line 1\n');
      expect(batch[1]?.ok).toBe(false);
      expect(failedMessage).toContain('page');
      expect(batch[2]).toEqual({ ok: true, text: page });

      const oversized = Array.from({ length: pageBatchLimit + 1 }, () => file.first);
      const rejected = yield* Effect.exit(client.readPages({ indices: oversized }));

      expect(Exit.isFailure(rejected)).toBe(true);
      expect((yield* Effect.flip(client.readPage({ index: -1 }))).message).toContain('page');
    }).pipe(Effect.provide(protocol));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('searches the snapshot, and only a newer search stops an older one', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const connect = yield* host(root, yield* makeFolders);
    const channel = new MessageChannel();
    connect(messageSocket(channel.port2));
    const transport = Layer.effect(Socket.Socket, messageSocket(channel.port1));
    const protocol = clientProtocol.pipe(Layer.provide(transport));

    yield* Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);

      const early = yield* Effect.flip(
        client.searchText({ query: 'line', files: [0], hidden: [], opened: [], quiet: [] }),
      );

      expect(early.message).toContain('Reload');

      const { review } = yield* client.readReview({});
      const long = review.files.findIndex(({ path }) => path === 'long.txt');

      yield* files.writeFileString(root + '/long.txt', 'changed');

      const others = [...review.files.keys()].filter((index) => index !== long);

      const search = (query: string) =>
        client.searchText({ query, files: [long], hidden: others, opened: [], quiet: [] });

      const [old, page, last] = yield* Effect.all(
        [Effect.exit(search('absent')), client.readPage({ index: 0 }), search('Line 2000')],
        { concurrency: 'unbounded' },
      );

      expect(Exit.isFailure(old)).toBe(true);
      expect(page).not.toBe('');
      expect(last.lines).toMatchObject([{ file: long, kind: 'added', line: 2000, count: 1 }]);

      const many = yield* search('line');

      expect(many.more).toBe(true);
      expect(many.lines).toHaveLength(matchLimit);

      const elsewhere = yield* client.searchText({
        query: 'Line',
        files: others,
        hidden: [long],
        opened: [],
        quiet: [],
      });

      expect(elsewhere.hidden).toBe(1);
      expect(last.hidden).toBe(0);
    }).pipe(Effect.provide(protocol));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('overlapping reloads retain just one snapshot per client', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const directory = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);

    const connect = yield* host(root, { data: root, config: root }).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        // A save names the folder it wants, and its folder is no snapshot.
        makeTempDirectoryScoped: (options) =>
          service.makeTempDirectoryScoped(options ?? { directory }),
      })),
    );

    const channel = new MessageChannel();
    connect(messageSocket(channel.port2));
    const transport = Layer.effect(Socket.Socket, messageSocket(channel.port1));
    const protocol = clientProtocol.pipe(Layer.provide(transport));

    yield* Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);

      yield* Effect.all([client.readReview({}), client.readReview({}), client.readReview({})], {
        concurrency: 'unbounded',
      });

      expect(yield* files.readDirectory(directory)).toHaveLength(1);
    }).pipe(Effect.provide(protocol));

    channel.port1.close();

    const remaining = yield* files.readDirectory(directory).pipe(
      Effect.repeat({
        while: (entries) => entries.length > 0,
        times: 50,
        schedule: Schedule.spaced('10 millis'),
      }),
    );

    expect(remaining).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('releases the snapshot when a client disconnects during a reload', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const directory = yield* files.makeTempDirectoryScoped();
    const started = yield* Deferred.make<undefined>();

    const block = files
      .makeTempDirectoryScoped({ directory })
      .pipe(Effect.andThen(Deferred.succeed(started, undefined)), Effect.andThen(Effect.never));

    const connect = yield* host(directory, { data: directory, config: directory }).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeTempDirectoryScoped: () => block,
      })),
    );

    const channel = new MessageChannel();
    connect(messageSocket(channel.port2));
    const transport = Layer.effect(Socket.Socket, messageSocket(channel.port1));
    const protocol = clientProtocol.pipe(Layer.provide(transport));

    yield* Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);
      yield* Effect.forkScoped(client.readReview({}));
      yield* Deferred.await(started);
      expect(yield* files.readDirectory(directory)).toHaveLength(1);
      channel.port1.close();

      const remaining = yield* files.readDirectory(directory).pipe(
        Effect.repeat({
          while: (entries) => entries.length > 0,
          times: 50,
          schedule: Schedule.spaced('10 millis'),
        }),
      );

      expect(remaining).toEqual([]);
    }).pipe(Effect.provide(protocol));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

describe.each(['desktop', 'browser'])('the end of the app over %s', (mode) => {
  it.live(
    'waits for marks and comments that are still to be saved',
    () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const root = yield* files.makeTempDirectoryScoped();
        const folders = yield* makeFolders;
        yield* createFixture(root);
        const started = yield* Deferred.make<undefined>();
        const release = yield* Deferred.make<undefined>();
        const app = yield* Scope.make();

        // Holds the first mark until the app ends.
        const connect = yield* host(root, folders).pipe(
          Effect.updateService(FileSystem.FileSystem, (service) => ({
            ...service,
            makeTempDirectoryScoped: (options) =>
              options?.directory === folders.data + '/viewed'
                ? Deferred.succeed(started, undefined).pipe(
                    Effect.andThen(Deferred.await(release)),
                    Effect.andThen(service.makeTempDirectoryScoped(options)),
                  )
                : service.makeTempDirectoryScoped(options),
          })),
          Scope.provide(app),
        );

        // Added after the host, so it runs before the host ends, as the browser server does.
        yield* Scope.addFinalizer(app, Deferred.succeed(release, undefined));

        const client = yield* makeClient(mode, connect).pipe(Scope.provide(app));
        const { review } = yield* client.readReview({});
        const long = review.files.findIndex(({ path }) => path === 'long.txt');
        const readme = review.files.findIndex(({ path }) => path === 'README.md');

        const comment = {
          kind: 'lines' as const,
          id: 'a',
          index: readme,
          lines: { old: [], new: [[1, 1] as const] },
          under: 'new' as const,
          text: 'Why?',
        };

        const saves = [
          client.saveMarks({ marks: [{ index: long, viewed: true }] }),
          client.saveMarks({ marks: [{ index: readme, viewed: true }] }),
          client.saveComments({ comments: [comment] }),
        ];

        yield* Effect.forkChild(Effect.all(saves, { concurrency: 'unbounded' }), {
          startImmediately: true,
        });

        yield* Deferred.await(started);
        // The host takes requests in order, so it has every save once it answers this one.
        yield* client.readPage({ index: 0 });
        yield* Scope.close(app, Exit.void);

        const next = yield* makeClient('desktop', yield* host(root, folders));
        const { marks, comments } = yield* next.readReview({});

        expect({ viewed: marks.viewed, comments: comments.shown }).toEqual({
          viewed: [long, readme],
          comments: [comment],
        });
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    15000,
  );
});
