import { Effect, Predicate, Stream } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { gitEnvironment } from './gitEnvironment.ts';
import { ReviewError } from './review.ts';
import type { Review } from './review.ts';

const execute = Effect.fn('execute')(
  function* (root: string, args: string[]) {
    const child = yield* ChildProcess.make('git', ['-C', root, '-c', 'color.ui=false', ...args], {
      ...gitEnvironment,
      stderr: 'ignore',
    });

    const output = yield* Stream.mkString(Stream.decodeText(child.stdout));
    const code = yield* child.exitCode;

    return { code, output };
  },
  Effect.scoped,
  Effect.mapError((error) => {
    const message = Predicate.isTagged(error.reason, 'NotFound')
      ? 'Git is missing. Install Git and restart Lagotto.'
      : error.message;

    return new ReviewError({ message });
  }),
);

const git = Effect.fn('git')(function* (root: string, args: string[], message?: string) {
  const result = yield* execute(root, args);

  if (result.code !== 0) {
    return yield* new ReviewError({ message: message ?? 'Git could not read the changes.' });
  }

  return result.output;
});

const tracked = (output: string) => {
  if (!output) {
    return [];
  }

  const separator = output.indexOf('\0\0');
  const names = output.slice(0, separator).split('\0');
  const patches = output.slice(separator + 2).split(/^(?=diff --git )/mu);
  const files = [];
  let patchIndex = 0;
  let cursor = 0;

  while (cursor < names.length) {
    const header = names[cursor++] ?? '';
    const status = header.split(' ').at(-1)?.charAt(0) ?? '';

    if (status === 'R' || status === 'C') {
      cursor++;
    }

    const path = names[cursor++] ?? '';
    // A type change has one raw record but separate delete and add patches.
    const count = status === 'T' ? 2 : 1;
    const patch = patches.slice(patchIndex, patchIndex + count).join('');

    files.push({ path, status, patch });
    patchIndex += count;
  }

  return files;
};

const options = [
  'diff',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--default-prefix',
  '--ignore-submodules=dirty',
];

const untracked = Effect.fn('untracked')(function* (root: string, path: string) {
  const result = yield* execute(root, [...options, '--no-index', '--', '/dev/null', path]);

  if (result.code > 1) {
    return yield* new ReviewError({ message: 'Cannot read ' + path });
  }

  return { path, status: '?', patch: result.output };
});

export const readReview = Effect.fn('readReview')(function* (
  directory: string,
): Effect.fn.Return<typeof Review.Type, ReviewError, ChildProcessSpawner.ChildProcessSpawner> {
  const location = yield* git(
    directory,
    ['rev-parse', '--show-toplevel'],
    'This path is not a Git repository.',
  );

  const root = location.slice(0, -1);
  const remote = yield* execute(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const base = remote.code === 0 ? remote.output.trim() : 'main';

  const ancestor = yield* git(
    root,
    ['merge-base', 'HEAD', base],
    'No common base found with ' + base + '.',
  );

  const branch = yield* git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);

  const changes = yield* git(root, [
    ...options,
    '--find-renames',
    '--raw',
    '-z',
    '-p',
    ancestor.trim(),
    '--',
  ]);

  const others = yield* git(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  const paths = others.split('\0').filter(Boolean);

  const additions = yield* Effect.forEach(paths, (path) => untracked(root, path), {
    concurrency: 4,
  });

  return { branch: branch.trim(), base, files: [...tracked(changes), ...additions] };
});
