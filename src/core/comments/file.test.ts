import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Duration, Effect, FileSystem, PlatformError } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { commentsFormat } from './comments.ts';
import { savedComments } from './file.ts';

const topic = { repository: '/code/one/.git', branch: 'refs/heads/topic' };
const other = { repository: '/code/one/.git', branch: 'refs/heads/other' };

const comment = (id: string, text: string, code = ['one();']) => ({
  id,
  path: 'one.ts',
  text,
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

const readPath = Effect.fn('readPath')(function* (folder: string) {
  const files = yield* FileSystem.FileSystem;
  const names = yield* files.readDirectory(folder + '/comments');

  return folder + '/comments/' + (names.find((name) => name.endsWith('.json')) ?? '');
});

const stateOf = (text: string) => commentsFormat.parse(text).state;

it('takes a file with a comment about no lines as damaged', () => {
  const text = JSON.stringify({ version: 1, comments: [comment('a', 'Why?')] });

  expect(stateOf(text)).toBe('saved');
  expect(stateOf(text.replace('"line":1', '"line":0'))).toBe('damaged');
  expect(stateOf(text.replace('["one();"]', '[]'))).toBe('damaged');
});

it.live('keeps the comments of each branch, and what they were first about', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = (yield* files.makeTempDirectoryScoped()) + '/new/lagotto';
    const { save } = savedComments(folder);

    yield* save(topic, [comment('a', 'First'), comment('b', 'Second')]);
    yield* save(other, [comment('c', 'Elsewhere')]);
    yield* savedComments(folder).save(topic, [comment('a', 'First, again', ['two();'])]);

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
    yield* save(topic, [comment('a', ' \n'), comment('c', '')]);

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
