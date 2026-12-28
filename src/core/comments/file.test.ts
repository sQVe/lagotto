import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Duration, Effect, FileSystem, PlatformError } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { commentsFormat } from './comments.ts';
import { savedComments } from './file.ts';

// Lets Vitest's `--changed` see files this test reads without importing them.
import.meta.glob('./fixtures/*.json', { query: '?raw' });

const topic = { repository: '/code/one/.git', branch: 'refs/heads/topic' };
const other = { repository: '/code/one/.git', branch: 'refs/heads/other' };

const quoted = (code: readonly string[]) => ({
  path: 'one.ts',
  quotes: [
    {
      side: 'new' as const,
      line: 1,
      code,
      before: [],
      after: [],
      copies: 1,
      earlier: 0,
      rival: 0,
      alike: 0,
    },
  ],
});

const comment = (id: string, text: string, code = ['one();']) => ({
  id,
  text,
  about: { kind: 'lines' as const, ...quoted(code) },
});

const readPath = Effect.fn('readPath')(function* (folder: string) {
  const files = yield* FileSystem.FileSystem;
  const names = yield* files.readDirectory(folder + '/comments');

  return folder + '/comments/' + (names.find((name) => name.endsWith('.json')) ?? '');
});

const stateOf = (text: string) => commentsFormat.parse(text).state;

it('takes a file with a comment about no lines as damaged', () => {
  const text = JSON.stringify({ version: 2, comments: [comment('a', 'Why?')] });

  expect(stateOf(text)).toBe('saved');
  expect(stateOf(text.replace('"line":1', '"line":0'))).toBe('damaged');
  expect(stateOf(text.replace('["one();"]', '[]'))).toBe('damaged');
});

const openFixture = Effect.fn('openFixture')(function* (name: string) {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.makeTempDirectoryScoped();

  yield* savedComments(folder).save(topic, [comment('b', 'Second')]);

  const path = yield* readPath(folder);

  yield* files.copyFile('src/core/comments/fixtures/' + name, path);

  const { open, save } = savedComments(folder);

  return { path, open: open(topic), save: save(topic, [comment('b', 'Second')]) };
});

const onFile = { path: 'two.ts', from: 'one.ts' };

const onCharacters = {
  id: 'a',
  text: 'Why?',
  about: {
    kind: 'lines',
    ...onFile,
    quotes: [
      {
        side: 'new',
        line: 3,
        code: ['let first = 1;'],
        from: 4,
        to: 9,
        before: ['one();', 'two();'],
        after: ['three();'],
        copies: 1,
        earlier: 0,
        rival: 0,
        alike: 0,
      },
    ],
  },
};

it.live('reads comments from when all were about lines, and keeps them at the next save', () =>
  Effect.gen(function* () {
    const { open, save } = yield* openFixture('commentsVersion1.json');

    expect((yield* open).saved.comments).toEqual([onCharacters]);
    yield* save;
    expect((yield* open).saved.comments).toEqual([onCharacters, comment('b', 'Second')]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps comments on the review, on a file and on lines', () =>
  Effect.gen(function* () {
    const { open, save } = yield* openFixture('commentsVersion2.json');

    yield* save;

    expect((yield* open).saved.comments).toEqual([
      { id: 'r', text: 'Good split.', about: { kind: 'review' } },
      { id: 'f', text: 'Move this.', about: { kind: 'file', ...onFile } },
      onCharacters,
      comment('b', 'Second'),
    ]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves comments from a newer Lagotto alone', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const { path, open, save } = yield* openFixture('commentsVersion2.json');
    const newer = (yield* files.readFileString(path)).replace('"version": 2', '"version": 3');

    yield* files.writeFileString(path, newer);

    const { problem } = yield* open;

    expect(problem).toContain('are from a newer Lagotto');
    expect((yield* Effect.flip(save)).message).toBe(problem);
    expect(yield* files.readFileString(path)).toBe(newer);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps the comments of each branch, and what they were first about', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = (yield* files.makeTempDirectoryScoped()) + '/new/lagotto';
    const { save } = savedComments(folder);

    yield* save(topic, [comment('a', 'First'), comment('b', 'Second')]);
    yield* save(other, [comment('c', 'Elsewhere')]);

    yield* savedComments(folder).save(topic, [
      { ...comment('a', 'First, again', ['two();']), before: 'First' },
    ]);

    const { saved } = yield* savedComments(folder).open(topic);

    expect(saved.comments).toEqual([comment('a', 'First, again'), comment('b', 'Second')]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

/** Saves on a disk that answers with this code when asked to finish writing. */
const saveOn = Effect.fn('saveOn')(function* (folder: string, code: string, text: string) {
  const refuse = Effect.fail(
    PlatformError.systemError({
      _tag: 'Unknown',
      module: 'FileSystem',
      method: 'sync',
      cause: Object.assign(new Error(code), { code }),
    }),
  );

  return yield* savedComments(folder)
    .save(topic, [comment('a', text)])
    .pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        open: (...input) =>
          service.open(...input).pipe(
            Effect.map((file) => ({
              ...file,
              writeAll: (bytes: Uint8Array) => file.writeAll(bytes),
              sync: refuse,
            })),
          ),
      })),
    );
});

it.live('saves on a disk that cannot say when it is done, but not on a full one', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* saveOn(folder, 'EINVAL', 'First');
    yield* Effect.flip(saveOn(folder, 'ENOSPC', 'Second'));

    const { saved } = yield* savedComments(folder).open(topic);

    expect(saved.comments).toEqual([comment('a', 'First')]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('removes a comment that has no text left', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const { open, save } = savedComments(yield* files.makeTempDirectoryScoped());

    yield* save(topic, [comment('a', 'First'), comment('b', 'Second')]);
    yield* save(topic, [{ ...comment('a', ' \n'), before: 'First' }, comment('c', '')]);

    expect((yield* open(topic)).saved.comments).toEqual([comment('b', 'Second')]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never replaces a damaged file, because nobody can write the comments again', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { open, save } = savedComments(folder);

    yield* save(topic, [comment('a', 'First')]);
    const path = yield* readPath(folder);
    const damaged = (yield* files.readFileString(path)).slice(0, -5);

    yield* files.writeFileString(path, damaged);
    const { saved, problem } = yield* open(topic);
    const error = yield* Effect.flip(save(topic, [comment('b', 'Second')]));

    expect(saved.comments).toEqual([]);
    expect(problem).toContain('Your comments in ' + path + ' are damaged');
    expect(problem).not.toContain('replaces');
    expect(error.message).toBe(problem);
    expect(yield* files.readFileString(path)).toBe(damaged);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('keeps comments however long nobody opened the branch', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { open, save } = savedComments(folder);
    const start = new Date(0);

    yield* save(topic, [comment('a', 'First')]);
    yield* files.utimes(yield* readPath(folder), start, start);
    yield* TestClock.adjust(Duration.days(4000));

    expect((yield* open(topic)).saved.comments).toHaveLength(1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts no comments when there is no file, or one that cannot be read', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { count, save } = savedComments(folder);

    expect(yield* count(topic)).toBe(0);
    yield* save(topic, [comment('a', 'First')]);
    expect(yield* count(topic)).toBe(1);
    yield* files.writeFileString(yield* readPath(folder), '{');
    expect(yield* count(topic)).toBe(0);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts the comments of one branch while the file of another hangs', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { count, save } = savedComments(folder);

    yield* save(topic, [comment('a', 'First')]);

    const slow = yield* readPath(folder);

    yield* save(other, [comment('b', 'Second')]);

    const hanging = {
      ...files,
      readFileString: (path: string) => (path === slow ? Effect.never : files.readFileString(path)),
    };

    const counting = Effect.provideService(FileSystem.FileSystem, hanging);

    yield* Effect.forkScoped(counting(count(topic)));
    yield* Effect.yieldNow;
    expect(yield* counting(count(other))).toBe(1);
    yield* save(other, [comment('c', 'Third')]);
    expect(yield* count(other)).toBe(2);
  }).pipe(Effect.timeout('3 seconds'), Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps both texts beside each other and refuses to delete a newer text', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const { save, open } = savedComments(yield* files.makeTempDirectoryScoped());
    const first = comment('a', 'First');
    const last = comment('b', 'Last');
    yield* save(topic, [first, last]);
    const edit = { ...comment('a', 'Second', ['other']), before: 'Old' };
    const [added] = yield* save(topic, [edit]);
    expect(added?.target).not.toBe(first.id);

    expect((yield* open(topic)).saved.comments).toEqual([
      first,
      { ...first, id: added?.target, text: 'Second' },
      last,
    ]);

    yield* save(topic, [{ ...first, before: 'Old', text: ' ' }]);
    expect((yield* open(topic)).saved.comments[0]).toEqual(first);
    yield* save(topic, [{ ...first, before: 'Old' }]);
    expect((yield* open(topic)).saved.comments).toHaveLength(3);
    yield* save(topic, [{ ...first, before: 'First', text: '' }]);
    yield* save(topic, [{ ...first, before: 'First', text: 'Restored' }]);
    expect((yield* open(topic)).saved.comments).toContainEqual({ ...first, text: 'Restored' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
