import { Effect, Option } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../../review.ts';
import { execute } from '../run.ts';
import { changeTree } from './trees.ts';

type Spawner = ChildProcessSpawner.ChildProcessSpawner;

interface Sides {
  readonly base: string;
  readonly ours: string;
  readonly theirs: string;
}

interface Bases {
  readonly from: string;
  readonly to: string;
  /** The commit that was checked out under the changes. */
  readonly head: string;
}

/** Git answers this when files conflict. */
const conflicts = 1;

const quoted = ['-c', 'core.quotePath=true'];

const stageOf = { ours: '2', theirs: '3' };

const linesIn = (output: string) => output.split('\n').filter(Boolean);

/** Merges two trees, and names the files that conflict the way Git writes them. */
const mergeTrees = Effect.fn('mergeTrees')(function* (
  scratch: string,
  { base, ours, theirs }: Sides,
  winner?: 'ours' | 'theirs',
) {
  const wins = winner === undefined ? [] : ['-X', winner];

  const { code, output } = yield* execute(scratch, [
    ...quoted,
    '-c',
    // A file that was added to a folder goes with it when the other side moved that.
    'merge.directoryRenames=true',
    'merge-tree',
    '--write-tree',
    '--no-messages',
    ...wins,
    '--merge-base=' + base,
    ours,
    theirs,
  ]);

  const [tree = '', ...entries] = linesIn(output);

  if (code > conflicts || tree === '') {
    return yield* new ReviewError({ message: 'Git could not move an earlier version.' });
  }

  const stages = new Map<string, Map<string, string>>();

  for (const entry of entries) {
    const [record = '', path = ''] = entry.split('\t');

    const [mode = '', object = '', stage = ''] = record.split(' ');
    const known = stages.get(path) ?? new Map<string, string>();

    stages.set(path, known.set(stage, mode + ' ' + object));
  }

  return { tree, stages };
});

/** Merges two trees and lets one of them win each conflict. */
const mergeFor = Effect.fn('mergeFor')(function* (
  scratch: string,
  sides: Sides,
  winner: 'ours' | 'theirs',
) {
  const { tree, stages } = yield* mergeTrees(scratch, sides, winner);
  const nothing = '0 ' + '0'.repeat(tree.length);

  // Git settles only lines this way, and not a file that one side deleted or a submodule.
  const settled = Array.from(
    stages,
    ([path, sidesOf]) => (sidesOf.get(stageOf[winner]) ?? nothing) + '\t' + path,
  );

  return settled.length === 0 ? tree : yield* changeTree(scratch, tree, settled);
});

/** The files that differ, by name, as Git reads them into an index. */
const readChanged = Effect.fn('readChanged')(function* (scratch: string, one: string, two: string) {
  const args = [...quoted, 'diff-tree', '-r', '--no-renames', '--no-abbrev', one, two];
  const { code, output } = yield* execute(scratch, args);

  if (code !== 0) {
    return yield* new ReviewError({ message: 'Git could not move an earlier version.' });
  }

  const changed = new Map<string, string>();

  for (const line of linesIn(output)) {
    const [record = '', path = ''] = line.split('\t');
    const [, mode = '', , object = ''] = record.split(' ');

    changed.set(path, mode + ' ' + object + '\t' + path);
  }

  return changed;
});

/** The commits of the branch that edit any of the files, the newest first. */
const findCommits = Effect.fn('findCommits')(function* (
  scratch: string,
  { from, head }: Bases,
  paths: ReadonlySet<string>,
) {
  const range = from + '..' + head;

  const args = [
    'log',
    '-m',
    '--topo-order',
    '--no-renames',
    '--name-only',
    '--format=commit %H',
    range,
    '--',
  ];

  const { code, output } = yield* execute(scratch, [...quoted, ...args]);
  const commits = new Set<string>();
  let commit = '';

  // The commit can be gone after a rebase. Then nothing is known to have landed.
  for (const line of code === 0 ? linesIn(output) : []) {
    const [, found] = /^commit ([\da-f]{40,})$/u.exec(line) ?? [];

    if (found !== undefined) {
      commit = found;
    } else if (paths.has(line)) {
      commits.add(commit);
    }
  }

  return commits;
});

/**
 * Finds the newest version in the branch of each file whose changes the new base has already, such as
 * from a pull request below this one that was merged. What the base has beyond that is its own.
 */
const findLanded = Effect.fn('findLanded')(function* (
  scratch: string,
  bases: Bases,
  paths: Iterable<string>,
) {
  const { from, to } = bases;
  const left = new Set(paths);
  const landed: string[] = [];

  for (const commit of yield* findCommits(scratch, bases, left)) {
    if (left.size === 0) {
      break;
    }

    const sides = { base: from, ours: to, theirs: commit };
    const merged = Option.getOrUndefined(yield* Effect.option(mergeTrees(scratch, sides)));

    // A partial clone can lack what an older commit had, so nobody knows whether it landed. To say
    // that it did not can show an edit too many, but never hides one.
    if (!merged || Array.from(left).every((path) => merged.stages.has(path))) {
      continue;
    }

    const { tree, stages } = merged;
    const missing = yield* readChanged(scratch, to, tree);
    const changed = yield* readChanged(scratch, from, commit);

    for (const path of left) {
      const entry = changed.get(path);

      if (entry !== undefined && !stages.has(path) && !missing.has(path)) {
        landed.push(entry);
        left.delete(path);
      }
    }
  }

  return landed;
});

/**
 * Moves changes to another base, as a rebase does. Where the two conflict, the changes win. When the
 * version on screen has nothing but those there, what the base had stands in their place, so that the
 * comparison shows what the solution left out.
 */
export const moveTree = Effect.fn('moveTree')(function* (
  scratch: string,
  tree: string,
  bases: Bases & { readonly now: string },
): Effect.fn.Return<string, ReviewError, Spawner> {
  const { from, to, now } = bases;
  const plain = yield* mergeTrees(scratch, { base: from, ours: to, theirs: tree });

  if (plain.stages.size === 0) {
    return plain.tree;
  }

  const landed = yield* findLanded(scratch, bases, plain.stages.keys());
  const base = landed.length === 0 ? from : yield* changeTree(scratch, from, landed);
  const sides = { base, ours: to, theirs: tree };
  const changesWin = yield* mergeFor(scratch, sides, 'theirs');
  const baseWins = yield* mergeFor(scratch, sides, 'ours');

  return yield* mergeFor(scratch, { base: now, ours: changesWin, theirs: baseWins }, 'ours');
});
