import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const names = Array.from({ length: 12 }, (_, index) => 'file-' + (index + 10) + '.txt');

/** Each file has another length, so that no answer can pass for that of another file. */
const linesOf = (name: string) =>
  Array.from({ length: 300 + names.indexOf(name) }, (_, line) => name + ' ' + line);

/** A review of many files that each changed in the middle. */
const reviewMany = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();

  const write = (change: (lines: string[]) => string[]) =>
    Effect.forEach(names, (name) => {
      const text = change(linesOf(name)).join('\n') + '\n';

      return files.writeFileString(root + '/' + name, text);
    });

  yield* runGit(root, ['init', '-qb', 'main']);
  yield* write((lines) => lines);
  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Many files']);
  yield* write((lines) => lines.with(150, 'changed'));

  const review = yield* readReview(root);

  return { review, indexOf: (name: string) => review.files.findIndex(({ path }) => path === name) };
});

it.live('reads the old versions of many files at once, and each of them only once', () =>
  Effect.gen(function* () {
    const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
    let copies = 0;
    let running = 0;
    let most = 0;

    const counting = ChildProcessSpawner.make((command) => {
      const isCopy = ChildProcess.isStandardCommand(command) && command.args.includes('cat-file');

      if (!isCopy) {
        return processes.spawn(command);
      }

      const begin = Effect.sync(() => {
        copies += 1;
        running += 1;
        most = Math.max(most, running);
      });

      const end = Effect.sync(() => {
        running -= 1;
      });

      const counted = Effect.acquireRelease(begin, () => end);

      return Effect.andThen(counted, processes.spawn(command));
    });

    yield* Effect.gen(function* () {
      const { review, indexOf } = yield* reviewMany;
      const asked = [...names, ...names, ...names];
      const before = copies;

      const answers = yield* Effect.forEach(asked, (name) => review.readOldFile(indexOf(name)), {
        concurrency: 'unbounded',
      });

      expect(answers.map(({ lines }) => lines)).toEqual(asked.map((name) => linesOf(name).length));
      expect(copies - before).toBe(names.length);
      expect(most).toBe(6);

      for (const name of names) {
        const index = indexOf(name);
        const page = yield* review.readHidden({ index, old: 1, next: 1, lines: 100 });

        const shown = page.split('\n').slice(1, -1);
        const expected = linesOf(name).slice(0, 100);

        expect(shown).toEqual(expected.map((line) => ' ' + line));
      }
    }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, counting));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('finds the nested function and its comment in the snapshot behind a gap', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const path = root + '/names.ts';

    const source = [
      'export function review() {',
      '  /** Read the names. */',
      '  const readNames = () => {',
      ...Array.from({ length: 10 }, () => '    check();'),
      '  };',
      '}',
    ].join('\n');

    yield* runGit(root, ['init', '-qb', 'main']);
    yield* files.writeFileString(path, source);
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Names']);
    const edited = source.split('\n').with(8, '    return;').join('\n');

    yield* files.writeFileString(path, edited);

    const review = yield* readReview(root);

    yield* files.writeFileString(path, '');

    expect(yield* review.readOldFile(0)).not.toHaveProperty('scopes');

    expect(yield* review.readOldFile(0, true)).toMatchObject({
      scopes: [
        { name: 'review', first: 1, last: 15 },
        {
          name: 'readNames',
          first: 3,
          start: 2,
          last: 14,
          about: { sentence: 'Read the names.', comment: 'Read the names.' },
        },
      ],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
