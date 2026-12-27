import { Effect, FileSystem, Stream } from 'effect';
import type { PlatformError } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { gitEnvironment } from '../src/core/gitEnvironment.ts';

export const buildFolder = 'dist';

const record = buildFolder + '/version';

const ask = Effect.fnUntraced(function* (args: string[]) {
  const child = yield* ChildProcess.make('git', args, { ...gitEnvironment, stderr: 'ignore' });
  const output = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString);

  return (yield* child.exitCode) === 0 ? output : undefined;
}, Effect.scoped);

/** The commit that is checked out, or nothing when files differ from it or Git cannot say. */
const readCommit = Effect.gen(function* () {
  const commit = yield* ask(['rev-parse', 'HEAD']);
  const edits = yield* ask(['status', '--porcelain']);

  return commit !== undefined && edits === '' ? commit.trim() : '';
}).pipe(Effect.orElseSucceed(() => ''));

/** Whether the last build finished and is one of the files that are here now. */
export const isBuilt: Effect.Effect<
  boolean,
  never,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const built = yield* Effect.orElseSucceed(files.readFileString(record), () => '');

  return built !== '' && built === (yield* readCommit);
});

/** Remembers which version a build is of, but only once all of it is there. */
export const recordBuild = <E, R>(
  build: Effect.Effect<void, E, R>,
): Effect.Effect<
  void,
  E | PlatformError.PlatformError,
  R | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;

    yield* files.remove(buildFolder, { recursive: true, force: true });

    const before = yield* readCommit;

    yield* build;

    // An edit during the build can be in one part of it and not in another.
    if (before !== '' && before === (yield* readCommit)) {
      yield* files.writeFileString(record, before);
    }
  });
