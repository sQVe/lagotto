import { Buffer } from 'node:buffer';
import { resolve } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import { execute, git } from '../run.ts';
import { applicable } from './sections.ts';
import type { StandIns } from './sections.ts';

type Spawner = ChildProcessSpawner.ChildProcessSpawner;

type Services = FileSystem.FileSystem | Spawner;

/** Changes, and the commit they start from. */
export interface Version {
  readonly base: string;
  readonly patch: Buffer;
}

interface Written {
  readonly tree: string;
  readonly standIns: StandIns;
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

  yield* files.makeDirectory(scratch + '/.git/info', { recursive: true });
  // A merge tool of the reader would decide for itself which side wins a conflict.
  yield* files.writeFileString(scratch + '/.git/info/attributes', '* merge=text\n');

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
): Effect.fn.Return<Written, ReviewError, Spawner> {
  const run = Effect.fnUntraced(function* (args: string[], input?: string | Uint8Array) {
    const { code, output } = yield* execute(scratch, args, input, indexFile);

    if (code !== 0) {
      return yield* new ReviewError({ message: 'Git could not build an earlier version.' });
    }

    return output.trim();
  });

  const { removed, parts, standIns } = applicable(patch);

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

  // A partial clone lacks the content of files that were never checked out.
  return { tree: yield* run(['write-tree', '--missing-ok']), standIns };
});

/** Puts other files in a tree. Each entry is one that Git can read into an index. */
const changeTree = Effect.fn('changeTree')(function* (
  scratch: string,
  tree: string,
  entries: readonly string[],
) {
  const index = scratch + '/.git/changing';
  const list = entries.map((entry) => entry + '\n').join('');

  const steps = [
    { args: ['read-tree', tree] },
    { args: ['update-index', '--index-info'], input: list },
    { args: ['write-tree', '--missing-ok'] },
  ];

  let changed = '';

  for (const { args, input } of steps) {
    const { code, output } = yield* execute(scratch, args, input, index);

    if (code !== 0) {
      return yield* new ReviewError({ message: 'Git could not build an earlier version.' });
    }

    changed = output.trim();
  }

  return changed;
});

/**
 * Takes over the files of a later version whose content is the same. One version can have a stand-in
 * where the other has the content, such as when Git was told to take a file for a binary one.
 */
export const takeSame = Effect.fn('takeSame')(function* (
  scratch: string,
  before: Written,
  after: Written,
): Effect.fn.Return<string, ReviewError, Spawner> {
  if (before.standIns.size === 0 && after.standIns.size === 0) {
    return before.tree;
  }

  const { code, output } = yield* execute(scratch, [
    '-c',
    'core.quotePath=true',
    'diff-tree',
    '-r',
    '--no-renames',
    '--no-abbrev',
    before.tree,
    after.tree,
  ]);

  if (code !== 0) {
    return yield* new ReviewError({ message: 'Git could not compare the versions.' });
  }

  const same = output.split('\n').flatMap((line) => {
    const [record = '', name = ''] = line.split('\t');
    const [mode = '', , object = '', next = ''] = record.slice(1).split(' ');
    const isSame = after.standIns.get(name) === object || before.standIns.get(name) === next;

    return isSame ? [mode + ' ' + next + '\t' + name] : [];
  });

  return same.length === 0 ? before.tree : yield* changeTree(scratch, before.tree, same);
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
