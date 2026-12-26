import { Buffer } from 'node:buffer';

import { Effect, FileSystem } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';

import { isCodePath } from '../../fileGroups.ts';
import type { ReviewError } from '../../review.ts';
import { captureDiff, captureUntracked, quietOptions, wholeOptions } from '../capture.ts';
import type { Capture } from '../capture.ts';
import type { Entry } from '../pages.ts';
import { readAttribute } from './attributes.ts';

/** The checkout, and the commit that the review compares it with. */
interface Compared {
  readonly root: string;
  readonly base: string;
}

/** Git takes paths as arguments, whose number has a limit. */
const pathsAtOnce = 200;

/** Text that Git leaves out, unless it is an id that Git wrote there itself. */
const textInId = /\$Id:(?! [\da-f]{40,64} \$)[^\n$]+\$/u;

/**
 * Lets Git take the rules in .gitattributes from a commit instead of from the disk. A Git that is too
 * old for it still reads those on the disk.
 */
const withRulesOf = (commit: string, env: Readonly<Record<string, string>> = {}) =>
  Effect.updateService(ChildProcessSpawner.ChildProcessSpawner, (spawner) => ({
    ...spawner,
    spawn: (command) =>
      spawner.spawn(ChildProcess.setEnv(command, { ...env, GIT_ATTR_SOURCE: commit })),
  }));

/** Finds the files of code for which the rules of the branch say something else than the base. */
const findNewRules = Effect.fnUntraced(function* (
  { root, base }: Compared,
  attribute: string,
  paths: readonly string[],
) {
  const names = Array.from(new Set(paths)).filter(isCodePath);
  const now = yield* readAttribute(root, attribute, names);
  const ruled = names.filter((name) => now.get(name) !== 'unspecified');
  const before = yield* readAttribute(root, attribute, ruled).pipe(withRulesOf(base));

  return ruled.flatMap((name) => {
    const value = now.get(name);

    return value === before.get(name) ? [] : [{ name, value }];
  });
});

/**
 * Finds the files of code in which Git leaves out text because the branch turned `ident` on. Without
 * another change, such a file is not even in the diff.
 */
export const findFolded = Effect.fn('findFolded')(function* (
  compared: Compared,
  paths: readonly string[],
): Effect.fn.Return<
  readonly string[],
  ReviewError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const fs = yield* FileSystem.FileSystem;
  const rules = yield* findNewRules(compared, 'ident', paths);
  const names = rules.flatMap(({ name, value }) => (value === 'set' ? [name] : []));

  const holdsText = Effect.fnUntraced(
    function* (name: string) {
      const place = compared.root + '/' + name;
      const { type } = yield* fs.lstat(place);

      if (type !== 'File') {
        return false;
      }

      const text = Buffer.from(yield* fs.readFile(place)).toString('latin1');

      return textInId.test(text);
    },
    // One that is gone by now shows no code either way.
    Effect.orElseSucceed(() => false),
  );

  return yield* Effect.filter(names, holdsText);
});

const namesOf = ({ path, from = path }: Entry) => [path, from];

/** Whether Git says that the content differs, in place of lines. */
const isBinary = ({ stops = [] }: Entry) => stops.some(([, line]) => line === 0);

/**
 * Reads the files again in which the branch hides code with rules of its own, by the rules of the
 * base. All others keep the diff that they have.
 */
export const showHiddenCode = Effect.fn('showHiddenCode')(function* (
  compared: Compared,
  {
    whole,
    quiet,
    others,
    copyIndex,
  }: {
    readonly whole: Capture;
    /** The diff without whitespace changes. */
    readonly quiet: Capture;
    /** More files that can have changed. */
    readonly others: readonly string[];
    readonly copyIndex: () => Effect.Effect<string, ReviewError>;
  },
) {
  const { root, base } = compared;
  const { index } = whole;
  const undrawn = index.files.filter(isBinary).flatMap(namesOf);
  const listed = index.files.map(({ path }) => path);
  const rules = yield* findNewRules(compared, 'diff', undrawn);
  const folded = yield* findFolded(compared, [...listed, ...others]);
  const hidden = new Set([...rules.map(({ name }) => name), ...folded]);

  if (hidden.size === 0) {
    return;
  }

  // Git only finds a rename when it reads both names.
  const pairs = index.files.map(namesOf).filter((pair) => pair.some((name) => hidden.has(name)));
  const names = new Set([...hidden, ...pairs.flat()]);
  const isRead = ({ path }: Entry) => names.has(path);
  const untracked = index.files.filter((file) => file.status === '?' && isRead(file));
  const before = index.files.length;

  const isText = !Array.from(names).some((name) => name.includes('\uFFFD'));
  const only = isText && names.size <= pathsAtOnce ? names : [];
  const range = [base, '--', ...only];

  const read = Effect.gen(function* () {
    yield* Effect.all(
      [
        captureDiff(root, whole, [...wholeOptions, ...range], 'listed'),
        // Without it, these files only show their whitespace changes.
        Effect.ignore(captureDiff(root, quiet, [...quietOptions, ...range])),
      ],
      { concurrency: 'unbounded' },
    );

    for (const { path } of untracked) {
      yield* captureUntracked(root, whole, path);
    }
  });

  // Git notes in the index which files are the same, and that depends on the rules.
  const env = { GIT_INDEX_FILE: yield* copyIndex(), GIT_LITERAL_PATHSPECS: '1' };

  yield* read.pipe(withRulesOf(base, env));

  index.files = index.files.filter((file, place) => {
    const isNew = place >= before;

    return isRead(file) === isNew;
  });
});
