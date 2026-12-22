import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { gitEnvironment } from '../src/core/gitEnvironment.ts';

const digits = 5;

const block = (length: number, index: number, start: number) =>
  Array.from({ length }, (_, i) => 'File ' + index + ' line ' + (start + i + 1) + '\n').join('');

const fileCount = 10_000;
const million = 1_000_000;
const chunk = 10_000;
const small = 10;
const outlier = 5000;
const combined = 100;

const scaleFiles = Effect.fn('scaleFiles')(function* (root: string, scale: string) {
  const files = yield* FileSystem.FileSystem;
  const count = scale === 'single' ? 1 : fileCount;
  const indices = Array.from({ length: count }, (_, index) => index);

  yield* Effect.forEach(
    indices,
    (index) =>
      Effect.gen(function* () {
        const name = String(index).padStart(digits, '0');
        let rows = combined;

        if (scale === 'single') {
          rows = million;
        }

        if (scale === 'mixed') {
          rows = index === outlier ? million - (count - 1) * small : small;
        }

        for (let start = 0; start < rows; start += chunk) {
          const length = Math.min(chunk, rows - start);

          yield* files.writeFileString(
            root + '/change-' + name + '.txt',
            block(length, index, start),
            {
              flag: 'a',
            },
          );
        }
      }),
    { discard: true, concurrency: 8 },
  );
});

export const createFixture = Effect.fn('createFixture')(function* (
  root: string,
  scale?: string,
): Effect.fn.Return<
  void,
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> {
  const files = yield* FileSystem.FileSystem;

  const git = Effect.fn('fixtureGit')(
    function* (args: string[]) {
      const child = yield* ChildProcess.make(
        'git',
        [
          '-C',
          root,
          '-c',
          'user.name=Lagotto',
          '-c',
          'user.email=fixture@example.invalid',
          '-c',
          'commit.gpgSign=false',
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'core.excludesFile=/dev/null',
          ...args,
        ],
        {
          ...gitEnvironment,
          env: { ...gitEnvironment.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
          stdout: 'ignore',
          stderr: 'inherit',
        },
      );

      if ((yield* child.exitCode) !== 0) {
        throw new Error('Fixture Git failed');
      }
    },
    (effect) => Effect.scoped(effect),
  );

  yield* git(['init', '-b', 'main']);

  if (scale !== undefined) {
    yield* git(['commit', '--allow-empty', '-m', 'Base']);
    yield* git(['switch', '-q', '-c', 'feature']);
    yield* scaleFiles(root, scale);
    yield* git(['add', '.']);
    yield* git(['commit', '-m', 'Scale review']);

    return;
  }

  yield* files.writeFileString(root + '/README.md', '# Example\n');
  yield* files.writeFileString(root + '/manual.md', 'Getting started\n');
  yield* git(['add', '.']);
  yield* git(['commit', '-m', 'Base']);
  yield* git(['switch', '-q', '-c', 'feature']);
  yield* files.writeFileString(root + '/README.md', '# Example\nCommitted\n');
  yield* files.makeDirectory(root + '/src');
  yield* files.writeFileString(root + '/src/main.ts', 'export const count = 1;\n');
  const lines = Array.from({ length: 2000 }, (_, index) => 'Line ' + (index + 1));

  yield* files.writeFileString(root + '/long.txt', lines.join('\n') + '\n');
  yield* git(['add', '.']);
  yield* git(['commit', '-m', 'Add example']);
  yield* git(['mv', 'manual.md', 'guide.md']);
  yield* files.writeFileString(root + '/README.md', '# Example\nCommitted\nWorking tree\n');
  yield* files.writeFileString(root + '/notes draft.txt', 'Untracked\n');
});
