import { basename } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Deferred, Effect, Exit, Fiber, FileSystem, Layer, Schedule } from 'effect';
import { ChildProcess } from 'effect/process';
import { RpcClient } from 'effect/rpc';
import type { RpcClientError } from 'effect/rpc';
import { Socket } from 'effect/socket';
import { describe, expect } from 'vitest';
import { WebSocket } from 'ws';

import { createFixture } from '../scripts/fixture.ts';
import { serveBrowser } from '../src/app/browserHost.ts';
import { host } from '../src/app/host.ts';
import type { Connect } from '../src/app/host.ts';
import { clientProtocol, messageSocket } from '../src/app/transport.ts';
import { gitEnvironment } from '../src/core/gitEnvironment.ts';
import type { Lines } from '../src/core/lineRanges.ts';
import { matchLimit, pageBatchLimit, Reviews } from '../src/core/review.ts';
import { runGit } from './runGit.ts';

type ReviewsClient = RpcClient.FromGroup<typeof Reviews, RpcClientError.RpcClientError>;

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const makeFolders = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;

  return {
    data: yield* files.makeTempDirectoryScoped(),
    config: yield* files.makeTempDirectoryScoped(),
  };
});

const startBrowser = (connect: Connect) => serveBrowser(connect, 0, { prebundle: false });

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

          const opened = yield* client.readReview();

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
            font: '',
            textSize: 13,
            tabWidth: 4,
            syntaxTheme: 'lagotto',
            editor: '',
            commentKey: 'shiftEnter',
          },
        });

        expect(review.branch).toBe('feature');
        expect(review.files).toHaveLength(5);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    15000,
  );
}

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
    const connections = yield* host(root, yield* makeFolders);
    const socket = yield* connectAs(mode, connections);
    const transport = Layer.succeed(Socket.Socket)(socket);
    const protocol = yield* Layer.build(clientProtocol.pipe(Layer.provide(transport)));

    return yield* RpcClient.make(Reviews).pipe(Effect.provide(protocol));
  });

  return { files, root, tools, seen, editor, connect };
});

describe.each(['desktop', 'browser'])('the editor over %s', (mode) => {
  it.live('opens the file of the review at its line', () =>
    Effect.gen(function* () {
      const { files, root, seen, editor, connect } = yield* prepareEditor(mode);
      const client = yield* connect;
      const { review } = yield* client.readReview();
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

      yield* client.readReview();
      yield* client.saveChoices({ changes: { editor: editor + ' {file}' } });
      const error = yield* Effect.flip(client.openInEditor({ index: -1, line: 1 }));

      expect(error.message).toBe('Unknown file.');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live('points to Settings without a command', () =>
    Effect.gen(function* () {
      const { connect } = yield* prepareEditor(mode);
      const client = yield* connect;

      yield* client.readReview();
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
      const { review } = yield* client.readReview();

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
      Effect.flatMap((client) => Effect.flip(client.readReview())),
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
      const { review } = yield* client.readReview();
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

      const { review } = yield* client.readReview();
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
        makeTempDirectoryScoped: () => service.makeTempDirectoryScoped({ directory }),
      })),
    );

    const channel = new MessageChannel();
    connect(messageSocket(channel.port2));
    const transport = Layer.effect(Socket.Socket, messageSocket(channel.port1));
    const protocol = clientProtocol.pipe(Layer.provide(transport));

    yield* Effect.gen(function* () {
      const client = yield* RpcClient.make(Reviews);

      yield* Effect.all([client.readReview(), client.readReview(), client.readReview()], {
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
      yield* Effect.forkScoped(client.readReview());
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

const windowsOf =
  (connect: Connect) =>
  <A, E>(
    use: (
      client: RpcClient.FromGroup<typeof Reviews, RpcClientError.RpcClientError>,
    ) => Effect.Effect<A, E>,
  ) =>
    Effect.gen(function* () {
      const channel = new MessageChannel();
      connect(messageSocket(channel.port2));
      const transport = Layer.effect(Socket.Socket, messageSocket(channel.port1));
      const protocol = clientProtocol.pipe(Layer.provide(transport));

      const result = yield* RpcClient.make(Reviews).pipe(
        Effect.flatMap(use),
        Effect.scoped,
        Effect.provide(protocol),
      );

      channel.port1.close();

      return result;
    });

const saveMarksOf = (client: ReviewsClient, changes: Parameters<ReviewsClient['saveMarks']>[0]) =>
  client.saveMarks(changes);

it.live('keeps a mark made right before the window closes, until the file changes', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const started = yield* Deferred.make<undefined>();
    const release = yield* Deferred.make<undefined>();

    // Holds each save until the test lets it go on.
    const connect = yield* host(root, { data: data, config: data }).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeTempDirectoryScoped: (options) =>
          options?.prefix === 'saving-'
            ? Deferred.succeed(started, undefined).pipe(
                Effect.andThen(Deferred.await(release)),
                Effect.andThen(service.makeTempDirectoryScoped(options)),
              )
            : service.makeTempDirectoryScoped(options),
      })),
    );

    const inWindow = windowsOf(connect);

    const indexOf = yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview();
        const index = review.files.findIndex(({ path }) => path === 'long.txt');

        yield* Effect.forkDetach(client.saveMarks({ marks: [{ index, viewed: true }] }));
        yield* Deferred.await(started);

        return index;
      }),
    );

    const readMarks = inWindow((client) =>
      client.readReview().pipe(Effect.map(({ marks }) => marks)),
    );

    const reloaded = yield* Effect.forkChild(readMarks);
    yield* Deferred.succeed(release, undefined);

    expect(yield* Fiber.join(reloaded)).toEqual({
      viewed: [indexOf],
      parts: [],
      changed: [],
      queue: [],
      cleared: [],
    });

    yield* files.writeFileString(root + '/long.txt', 'changed');

    expect(yield* readMarks).toEqual({
      viewed: [],
      parts: [],
      changed: [indexOf],
      queue: [{ index: indexOf, off: false }],
      cleared: [],
    });

    yield* inWindow((client) =>
      client
        .readReview()
        .pipe(Effect.andThen(client.saveMarks({ marks: [{ index: indexOf, viewed: false }] }))),
    );

    expect(yield* readMarks).toEqual({
      viewed: [],
      parts: [],
      changed: [],
      queue: [],
      cleared: [],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps the viewed lines of a file at their lines while others are added', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data: data, config: data }));

    const mark = (viewed: boolean, lines: Lines) =>
      inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview();
          const index = review.files.findIndex(({ path }) => path === 'long.txt');

          yield* client.saveMarks({ marks: [{ index, viewed, lines }] });

          return index;
        }),
      );

    const readMarks = inWindow((client) =>
      client.readReview().pipe(Effect.map(({ marks }) => marks)),
    );

    const index = yield* mark(true, { old: [], new: [[11, 20]] });
    const lines = { old: [], new: [[11, 20]] };

    expect(yield* readMarks).toEqual({
      viewed: [],
      parts: [{ index, lines, left: 1990 }],
      changed: [],
      queue: [],
      cleared: [],
    });

    const text = yield* files.readFileString(root + '/long.txt');
    yield* files.writeFileString(root + '/long.txt', 'never read\n' + text);

    expect(yield* readMarks).toEqual({
      viewed: [],
      parts: [{ index, lines: { old: [], new: [[12, 21]] }, left: 1991 }],
      changed: [index],
      queue: [],
      cleared: [],
    });

    yield* mark(true, { old: [], new: [[1, 2001]] });

    expect(yield* readMarks).toEqual({
      viewed: [index],
      parts: [],
      changed: [],
      queue: [],
      cleared: [],
    });

    yield* mark(false, { old: [], new: [[1, 1]] });

    expect(yield* readMarks).toEqual({
      viewed: [],
      parts: [{ index, lines: { old: [], new: [[2, 2001]] }, left: 1 }],
      changed: [],
      queue: [],
      cleared: [],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps comments at their code in both versions, also while files change', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data, config: data }));

    const readComments = inWindow((client) =>
      client.readReview().pipe(
        Effect.map(({ review, comments }) =>
          comments.shown.map(({ index, ...comment }) => ({
            ...comment,
            path: review.files[index]?.path,
          })),
        ),
      ),
    );

    const added = { id: 'a', under: 'new' as const, text: 'Why so long?' };
    const kept = { id: 'b', under: 'old' as const, text: 'Keep this.' };

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review, comments } = yield* client.readReview();
        const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);

        expect(comments).toEqual({ shown: [] });

        yield* client.saveComments({
          comments: [
            { ...added, index: indexOf('long.txt'), lines: { old: [], new: [[11, 20]] } },
            { ...kept, index: indexOf('README.md'), lines: { old: [[1, 1]], new: [] } },
          ],
        });
      }),
    );

    const text = yield* files.readFileString(root + '/long.txt');
    yield* files.writeFileString(root + '/long.txt', 'never read\n' + text);

    expect(yield* readComments).toEqual([
      { ...added, path: 'long.txt', lines: { old: [], new: [[12, 21]] } },
      { ...kept, path: 'README.md', lines: { old: [[1, 1]], new: [] } },
    ]);

    yield* files.writeFileString(root + '/long.txt', text.replace('Line 15\n', 'Line fifteen\n'));

    const code = Array.from({ length: 10 }, (_, line) => 'Line ' + (line + 11)).join('\n');

    expect((yield* readComments)[0]).toEqual({
      ...added,
      path: 'long.txt',
      lines: { old: [], new: [[11, 20]] },
      was: [code],
    });

    yield* files.remove(root + '/long.txt');
    expect(yield* readComments).toHaveLength(1);
    yield* files.writeFileString(root + '/long.txt', text);
    expect(yield* readComments).toHaveLength(2);

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review, comments } = yield* client.readReview();
        const [deleted = expect.fail('No comment.')] = comments.shown;

        yield* client.saveComments({ comments: [{ ...deleted, text: '' }] });
        yield* files.writeFileString(root + '/long.txt', 'never read\n' + text);

        const again = yield* client.readReview();

        expect(again.comments.unsaved).toMatchObject([
          { id: 'a', index: deleted.index, lines: { old: [], new: [[12, 21]] } },
        ]);

        expect(again.review.files[deleted.index]?.path).toBe(review.files[deleted.index]?.path);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('gives a comment that was deleted by mistake the code it was about', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data, config: data }));

    const save = (text: string) =>
      inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview();
          const index = review.files.findIndex(({ path }) => path === 'long.txt');
          const comment = { id: 'a', index, under: 'new' as const, text };

          yield* client.saveComments({
            comments: [{ ...comment, lines: { old: [], new: [[15, 15]] } }],
          });
        }),
      );

    yield* save('Why?');
    const text = yield* files.readFileString(root + '/long.txt');
    yield* files.writeFileString(root + '/long.txt', text.replace('Line 15\n', 'Line fifteen\n'));
    yield* save('');
    yield* save('Why?');

    const { comments } = yield* inWindow((client) => client.readReview());

    expect(comments.shown).toMatchObject([{ id: 'a', text: 'Why?', was: ['Line 15'] }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps comments on some characters, and the exact text once it changes', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));
    const comment = { id: 'a', under: 'new' as const, text: 'Why?' };

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview();
        const index = review.files.findIndex(({ path }) => path === 'long.txt');
        const lines = { old: [], new: [[15, 15] as const, [20, 21] as const] };

        yield* client.saveComments({
          comments: [{ ...comment, index, lines, characters: [5, 4] }],
        });
      }),
    );

    const readComments = inWindow((client) =>
      Effect.map(client.readReview(), ({ comments }) => comments.shown),
    );

    const path = root + '/long.txt';
    const text = yield* files.readFileString(path);

    yield* files.writeFileString(path, 'never read\n' + text.replace('Line 15\n', 'The line 15\n'));

    expect(yield* readComments).toMatchObject([
      { lines: { old: [], new: [[16, 16] as const, [21, 22] as const] }, characters: [9, 4] },
    ]);

    yield* files.writeFileString(path, text.replace('Line 15\n', 'Line fifteen\n'));
    const [changed] = yield* readComments;

    expect(changed?.was).toEqual(['15', 'Line 20\nLine']);
    expect(changed).not.toHaveProperty('characters');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const commentAt = (id: string, index: number, line: number) => {
  const lines = { old: [], new: [[line, line] as const] };

  return { id, index, under: 'new' as const, text: 'Why?', lines };
};

it.live('saves the other comments when the lines of one are unknown', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));

    const result = yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview();
        const index = review.files.findIndex(({ path }) => path === 'long.txt');

        return yield* Effect.exit(
          client.saveComments({
            comments: [
              commentAt('lost', index, 1_000_000),
              commentAt('gone', 1000, 1),
              commentAt('kept', index, 15),
              { ...commentAt('empty', 1000, 1), text: '' },
            ],
          }),
        );
      }),
    );

    const { comments } = yield* inWindow((client) => client.readReview());

    expect(Exit.isFailure(result)).toBe(true);
    expect(comments.shown.map(({ id }) => id)).toEqual(['kept']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const gitIn = (root: string) =>
  Effect.fn('git')(function* (args: string[]) {
    const author = ['-c', 'user.name=Lagotto', '-c', 'user.email=fixture@example.invalid'];
    const command = ['-C', root, ...author, ...args];

    const child = yield* ChildProcess.make('git', command, {
      ...gitEnvironment,
      stdout: 'ignore',
    });

    expect(yield* child.exitCode).toBe(0);
  }, Effect.scoped);

it.live('keeps a comment on the first line after an invisible byte order mark', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));
    const git = gitIn(root);
    const text = '\u{FEFF}first\nsecond\n';

    yield* git(['checkout', '-f', 'main']);
    yield* git(['checkout', '-b', 'marked']);
    yield* files.writeFileString(root + '/marked.txt', text);

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview();
        const index = review.files.findIndex(({ path }) => path === 'marked.txt');

        yield* client.saveComments({ comments: [commentAt('a', index, 1)] });
      }),
    );

    yield* git(['add', 'marked.txt']);
    yield* git(['commit', '-m', 'Add marked']);
    yield* git(['branch', '-f', 'main', 'marked']);
    yield* files.writeFileString(root + '/marked.txt', text + 'third\n');

    const { review, comments } = yield* inWindow((client) => client.readReview());

    expect(review.files.map(({ status }) => status)).toContain('M');
    expect(comments.shown).toHaveLength(1);
    expect(comments.shown[0]).not.toHaveProperty('was');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps comments in view when Git lists their file in another way', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));

    const git = gitIn(root);

    const readComments = inWindow((client) =>
      Effect.gen(function* () {
        const { review, comments } = yield* client.readReview();

        expect(comments.problem).toBeUndefined();

        return comments.shown.map(({ index, under, lines }) => {
          const { path, status } = review.files[index] ?? {};

          return { path, status, lines: lines[under] };
        });
      }),
    );

    const rows = Array.from({ length: 60 }, (_, line) => 'row ' + (line + 1) + '\n').join('');

    yield* git(['checkout', '-f', 'main']);
    yield* files.writeFileString(root + '/rows.txt', rows);
    yield* git(['add', 'rows.txt']);
    yield* git(['commit', '-m', 'Add rows']);
    yield* git(['checkout', '-b', 'rows']);
    yield* git(['mv', 'rows.txt', 'moved.txt']);
    yield* files.writeFileString(root + '/moved.txt', rows.replace('row 40\n', 'row forty\n'));

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview();
        const index = review.files.findIndex(({ path }) => path === 'moved.txt');

        yield* client.saveComments({ comments: [commentAt('a', index, 30)] });
      }),
    );

    yield* files.writeFileString(root + '/moved.txt', rows);
    expect(yield* readComments).toEqual([{ path: 'moved.txt', status: 'R', lines: [[30, 30]] }]);

    yield* git(['mv', 'moved.txt', 'again.txt']);
    expect(yield* readComments).toEqual([{ path: 'again.txt', status: 'R', lines: [[30, 30]] }]);

    yield* git(['mv', 'again.txt', 'rows.txt']);
    yield* files.writeFileString(root + '/rows.txt', rows.replace('row 50\n', 'row fifty\n'));
    expect(yield* readComments).toEqual([{ path: 'rows.txt', status: 'M', lines: [[30, 30]] }]);

    yield* files.writeFileString(root + '/rows.txt', rows.replace('row 30\n', 'row\0\n'));
    expect(yield* readComments).toEqual([{ path: 'rows.txt', status: 'M', lines: [[1, 1]] }]);

    yield* files.writeFileString(root + '/rows.txt', rows);
    yield* git(['mv', 'rows.txt', 'moved.txt']);
    yield* git(['commit', '-am', 'Move rows']);
    yield* git(['branch', '-f', 'main', 'rows']);
    yield* git(['rm', '--cached', 'moved.txt']);
    expect(yield* readComments).toEqual([{ path: 'moved.txt', status: '?', lines: [[30, 30]] }]);

    yield* files.remove(root + '/moved.txt');
    expect(yield* readComments).toEqual([{ path: 'moved.txt', status: 'D', lines: [[30, 30]] }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps the order of the files to review, and puts a viewed one that changed first', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data: data, config: data }));

    const save = (changes: Parameters<typeof saveMarksOf>[1]) =>
      inWindow((client) => client.readReview().pipe(Effect.andThen(saveMarksOf(client, changes))));

    const { review } = yield* inWindow((client) => client.readReview());
    const long = review.files.findIndex(({ path }) => path === 'long.txt');
    const [one = -1, two = -1] = [...review.files.keys()].filter((index) => index !== long);

    const readQueue = inWindow((client) =>
      client.readReview().pipe(Effect.map(({ marks }) => marks.queue)),
    );

    yield* save({
      marks: [],
      places: [one, two, long].map((index) => ({ index, place: 'review' as const })),
    });

    yield* save({ marks: [], places: [{ index: one, place: 'review', off: true }] });

    expect(yield* readQueue).toEqual([
      { index: two, off: false },
      { index: long, off: false },
      { index: one, off: true },
    ]);

    yield* save({
      marks: [{ index: long, viewed: true }],
      places: [{ index: two, place: 'files' }],
    });

    expect(yield* readQueue).toEqual([{ index: one, off: true }]);

    yield* files.writeFileString(root + '/long.txt', 'changed');

    expect(yield* readQueue).toEqual([
      { index: long, off: false },
      { index: one, off: true },
    ]);

    // What is left of it still comes first once the reader has begun.
    yield* files.writeFileString(root + '/long.txt', 'changed\nmore');

    yield* save({
      marks: [{ index: long, viewed: true, lines: { old: [], new: [[1, 1]] } }],
    });

    expect((yield* readQueue)[0]).toEqual({ index: long, off: false });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps a cleared file cleared until it changes, and never one that is viewed', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data: data, config: data }));

    const save = (changes: Parameters<typeof saveMarksOf>[1]) =>
      inWindow((client) => client.readReview().pipe(Effect.andThen(saveMarksOf(client, changes))));

    const read = inWindow((client) => client.readReview());
    const { review } = yield* read;
    const long = review.files.findIndex(({ path }) => path === 'long.txt');
    const other = long === 0 ? 1 : 0;
    const places = [long, other].map((index) => ({ index, place: 'cleared' as const }));

    // Another window viewed one of them before this one cleared both.
    yield* save({ marks: [{ index: other, viewed: true }] });
    yield* save({ marks: [], places });

    expect((yield* read).marks).toMatchObject({
      viewed: [other],
      cleared: [{ index: long, changed: false }],
    });

    yield* files.writeFileString(root + '/long.txt', 'changed');

    expect((yield* read).marks).toMatchObject({
      changed: [],
      queue: [],
      cleared: [{ index: long, changed: true }],
    });

    yield* save({ marks: [], places: [{ index: long, place: 'files' }] });

    expect((yield* read).marks.cleared).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
