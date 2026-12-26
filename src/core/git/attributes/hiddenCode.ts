import { Buffer } from 'node:buffer';

import { Effect, FileSystem, Option } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';

import { isCodePath } from '../../fileGroups.ts';
import { ReviewError } from '../../review.ts';
import { captureDiff, captureUntracked, quietOptions, wholeOptions } from '../capture.ts';
import type { Capture } from '../capture.ts';
import type { Entry } from '../pages.ts';
import { execute } from '../run.ts';
import { readAttribute } from './attributes.ts';
import { holdsText, lostText } from './idText.ts';

/** The checkout, and the commit that the review compares it with. */
interface Compared {
  readonly root: string;
  readonly base: string;
}

/** Git takes paths as arguments, whose number has a limit. */
const pathsAtOnce = 200;

/** Stands for the bytes of a name that are not UTF-8. */
const replacement = '\uFFFD';

/** The rules decide what is hidden, so a file with rules counts like code. */
const isShown = (path: string) => isCodePath(path) || /(?:^|\/)\.gitattributes$/u.test(path);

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
  const names = Array.from(new Set(paths)).filter(isShown);
  const now = yield* readAttribute(root, attribute, names);
  const ruled = names.filter((name) => now.get(name) !== 'unspecified');
  const before = yield* readAttribute(root, attribute, ruled).pipe(withRulesOf(base));

  return ruled.flatMap((name) => {
    const value = now.get(name);

    return value === before.get(name) ? [] : [{ name, value }];
  });
});

/** Finds the files whose staged content has the start of an id with something in it. */
const findStagedIds = Effect.fnUntraced(function* (root: string) {
  const list = ['--cached', '--text', '--files-with-matches', '-z', '--no-color'];
  const search = [...list, '--no-recurse-submodules', '--fixed-strings', '-e', '$Id:'];
  const { code, output } = yield* execute(root, ['grep', ...search]);

  // Without a match, Git answers 1.
  return code > 1
    ? yield* new ReviewError({ message: 'Git could not search the staged files.' })
    : new Set(output.split('\0'));
});

/**
 * Finds the files of code in which Git leaves out text because the branch turned `ident` on. Without
 * another change, such a file is not even in the diff.
 */
const findText = Effect.fnUntraced(function* (compared: Compared, paths: readonly string[]) {
  const fs = yield* FileSystem.FileSystem;
  const { root } = compared;
  const rules = yield* findNewRules(compared, 'ident', paths);
  const names = rules.flatMap(({ name, value }) => (value === 'set' ? [name] : []));
  const stagedIds = names.length > 0 ? yield* findStagedIds(root) : new Set<string>();

  const readDisk = Effect.fnUntraced(
    function* (name: string) {
      const place = root + '/' + name;
      const { type } = yield* fs.lstat(place);

      return type === 'File' ? Buffer.from(yield* fs.readFile(place)).toString('latin1') : '';
    },
    // One that is gone by now shows no code either way.
    Effect.orElseSucceed(() => ''),
  );

  const onDisk: string[] = [];
  /** Checking them out took the text out of the file on the disk. */
  const onlyStaged: string[] = [];

  for (const name of names) {
    const text = yield* readDisk(name);

    if (stagedIds.has(name)) {
      const { code, bytes } = yield* execute(root, ['cat-file', 'blob', ':0:' + name]);

      if (code === 0 && lostText(bytes.toString('latin1'), text)) {
        onlyStaged.push(name);

        continue;
      }
    }

    // A file cannot be found by such a name, so nothing says that it hides no text.
    if (name.includes(replacement) || holdsText(text)) {
      onDisk.push(name);
    }
  }

  return { onDisk, onlyStaged };
});

/** Finds the files whose text Git leaves out because of a rule of the branch. */
export const findFolded = Effect.fn('findFolded')(function* (
  compared: Compared,
  paths: readonly string[],
) {
  const { onDisk, onlyStaged } = yield* findText(compared, paths);

  return [...onDisk, ...onlyStaged];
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
  const { onDisk, onlyStaged } = yield* findText(compared, [...listed, ...others]);

  if (rules.length + onDisk.length + onlyStaged.length === 0) {
    return;
  }

  const copy = yield* Effect.option(copyIndex());

  // Without an index, Git has no files to compare. The review then stays as it is.
  if (Option.isNone(copy)) {
    return;
  }

  /** Git only finds a rename when it reads both names. */
  const withPairs = (names: readonly string[]) => {
    const hidden = new Set(names);
    const pairs = index.files.map(namesOf);

    return [...names, ...pairs.filter((pair) => pair.some((name) => hidden.has(name))).flat()];
  };

  const readAgain = Effect.fnUntraced(function* (
    names: ReadonlySet<string>,
    from: readonly string[] = [],
  ) {
    if (names.size === 0) {
      return;
    }

    const isRead = ({ path }: Entry) => names.has(path);
    const untracked = index.files.filter((file) => file.status === '?' && isRead(file));
    const before = index.files.length;
    const isText = !Array.from(names).some((name) => name.includes(replacement));
    const only = isText && names.size <= pathsAtOnce ? names : [];
    const range = [...from, base, '--', ...only];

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

    index.files = index.files.filter((file, place) => {
      const isNew = place >= before;

      return isRead(file) === isNew;
    });
  });

  const staged = new Set(withPairs(onlyStaged));
  const names = withPairs([...rules.map(({ name }) => name), ...onDisk]);
  const edited = new Set(names.filter((name) => !staged.has(name)));

  // Git notes in the index which files are the same, and that depends on the rules.
  const env = { GIT_INDEX_FILE: copy.value, GIT_LITERAL_PATHSPECS: '1' };

  yield* readAgain(edited).pipe(
    Effect.andThen(readAgain(staged, ['--cached'])),
    withRulesOf(base, env),
  );
});
