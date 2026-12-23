import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem, Stream } from 'effect';
import { ChildProcess } from 'effect/process';
import { expect } from 'vitest';

import { createFixture } from '../scripts/fixture.ts';
import { readReview } from '../src/core/git.ts';
import { gitEnvironment } from '../src/core/gitEnvironment.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const run = Effect.fn('run')(function* (root: string, args: string[]) {
  const author = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
  const child = yield* ChildProcess.make('git', ['-C', root, ...author, ...args], gitEnvironment);
  const output = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString);
  const code = yield* child.exitCode;

  if (code !== 0) {
    return yield* Effect.die(new Error('git ' + args.join(' ') + ' exited with ' + code));
  }

  return output.trim();
});

/** A fixture under review, and a worktree of its base. */
const start = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.makeTempDirectoryScoped();
  const root = folder + '/review';
  const base = folder + '/base';

  yield* files.makeDirectory(root);
  yield* createFixture(root);
  yield* run(root, ['worktree', 'add', '--quiet', base, 'main']);

  return { files, root, base, path: base + '/lagotto.json' };
});

const commit = Effect.fn('commit')(function* (root: string) {
  yield* run(root, ['add', 'lagotto.json']);
  yield* run(root, ['commit', '--quiet', '-m', 'Say what to hide']);
});

it.effect('reads lagotto.json from the base, and never from the branch or the working tree', () =>
  Effect.gen(function* () {
    const { files, root, base, path } = yield* start;
    const own = root + '/lagotto.json';

    yield* files.writeFileString(own, '{ "hide": ["*"] }');
    expect(yield* readReview(root)).not.toHaveProperty('lagottoFile');
    yield* commit(root);
    expect(yield* readReview(root)).not.toHaveProperty('lagottoFile');

    yield* files.writeFileString(path, '{ "hide": ["*.md"] }');
    yield* commit(base);

    expect(yield* readReview(root + '/src')).toMatchObject({
      base: 'main',
      lagottoFile: { hide: ['*.md'] },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('never follows a link in the base', () =>
  Effect.gen(function* () {
    const { files, root, base, path } = yield* start;

    yield* files.writeFileString(base + '/../secret.json', '{ "hide": ["*"], "secret": 1 }');
    yield* files.symlink('../secret.json', path);
    yield* commit(base);

    expect((yield* readReview(root)).lagottoFile).toEqual({
      hide: [],
      problem: 'lagotto.json on main is not a file. It hides nothing.',
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each([
  [
    'a file that is too large',
    ' '.repeat(65_536) + '{}',
    'is larger than 64 KB. It hides nothing.',
  ],
  ['bytes that are no text', new Uint8Array([123, 255, 125]), 'cannot be read. It hides nothing.'],
  ['a file that is cut off', '{ "hide": [', 'is not a JSON object. It hides nothing.'],
] as const)('opens the review with %s', ([, content, fault]) =>
  Effect.gen(function* () {
    const { files, root, base, path } = yield* start;
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;

    yield* files.writeFile(path, bytes);
    yield* commit(base);
    const review = yield* readReview(root);

    expect(review.files).toHaveLength(5);
    expect(review.lagottoFile).toEqual({ hide: [], problem: 'lagotto.json on main ' + fault });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('opens the review when Git has lost the file', () =>
  Effect.gen(function* () {
    const { files, root, base, path } = yield* start;

    yield* files.writeFileString(path, '{ "hide": ["*.lost"] }');
    yield* commit(base);
    const object = yield* run(root, ['rev-parse', 'main:lagotto.json']);

    yield* files.remove(`${root}/.git/objects/${object.slice(0, 2)}/${object.slice(2)}`);

    expect((yield* readReview(root)).lagottoFile?.problem).toContain('cannot be read');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
