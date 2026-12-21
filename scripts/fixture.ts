import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { gitEnvironment } from '../src/core/gitEnvironment.ts';

export const createFixture = Effect.fn('createFixture')(function* (
  root: string,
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
