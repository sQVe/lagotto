import { Buffer } from 'node:buffer';
import { resolve } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import { execute, git } from '../run.ts';
import { applicable } from './sections.ts';

type Spawner = ChildProcessSpawner.ChildProcessSpawner;

type Services = FileSystem.FileSystem | Spawner;

/** Changes, and the commit they start from. */
export interface Version {
  readonly base: string;
  readonly patch: Buffer;
}

/** Git answers this when files conflict, and then takes our choice for them. */
const conflicts = 1;

/**
 * Makes a repository of its own that can read the objects of another, so that nothing is ever written
 * to that one.
 */
export const makeScratch = Effect.fn('makeScratch')(function* (
  root: string,
  folder: string,
): Effect.fn.Return<string, PlatformError.PlatformError | ReviewError, Services> {
  const files = yield* FileSystem.FileSystem;
  const scratch = folder + '/trees';
  const objects = yield* git(root, ['rev-parse', '--git-path', 'objects']);
  const format = yield* git(root, ['rev-parse', '--show-object-format']);

  yield* files.makeDirectory(scratch);
  yield* git(scratch, ['init', '--quiet', '--template=', '--object-format=' + format.trim()]);
  yield* files.makeDirectory(scratch + '/.git/objects/info', { recursive: true });

  yield* files.writeFileString(
    scratch + '/.git/objects/info/alternates',
    resolve(root, objects.slice(0, -1)) + '\n',
  );

  return scratch;
});

/** The settings of the reader must not change what a patch says. */
const exact = [
  '-c',
  'core.autocrlf=false',
  '-c',
  'core.safecrlf=false',
  '-c',
  'apply.ignoreWhitespace=no',
];

/**
 * Writes the files as they were with these changes. Those that did not change are the ones of the
 * base.
 */
export const writeTree = Effect.fn('writeTree')(function* (
  scratch: string,
  { base, patch }: Version,
  indexFile?: string,
): Effect.fn.Return<string, ReviewError, Spawner> {
  const run = Effect.fnUntraced(function* (args: string[], input?: string | Uint8Array) {
    const { code, output } = yield* execute(scratch, args, input, indexFile);

    if (code !== 0) {
      return yield* new ReviewError({ message: 'Git could not build an earlier version.' });
    }

    return output.trim();
  });

  const { removed, parts } = applicable(patch);

  yield* run(['read-tree', base]);

  if (removed.length > 0) {
    const nothing = '0 ' + '0'.repeat(base.length) + '\t';
    const list = removed.map((name) => nothing + name + '\n').join('');

    yield* run(['update-index', '--index-info'], Buffer.from(list, 'latin1'));
  }

  if (parts.length > 0) {
    yield* run(
      [...exact, 'apply', '--cached', '--unidiff-zero', '--whitespace=nowarn', '-'],
      Buffer.concat(parts),
    );
  }

  return yield* run(['write-tree']);
});

/** Moves changes to another base, as a rebase does. Where the two conflict, the changes win. */
export const moveTree = Effect.fn('moveTree')(function* (
  scratch: string,
  tree: string,
  { from, to }: { readonly from: string; readonly to: string },
): Effect.fn.Return<string, ReviewError, Spawner> {
  const { code, output } = yield* execute(scratch, [
    'merge-tree',
    '--write-tree',
    '--no-messages',
    '-X',
    'theirs',
    '--merge-base=' + from,
    to,
    tree,
  ]);

  const [moved = ''] = output.split('\n');

  if (code > conflicts || moved === '') {
    return yield* new ReviewError({ message: 'Git could not move an earlier version.' });
  }

  return moved;
});
