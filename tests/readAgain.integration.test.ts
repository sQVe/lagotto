import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Deferred, Effect, Exit, Fiber, FileSystem } from 'effect';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

/**
 * Makes a branch that adds a.txt, b.txt and c.txt. Git runs the command when it reads a.txt, which is
 * after it listed all three and before it reads the other two.
 */
const createBranch = Effect.fn('createBranch')(function* (command: string) {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const write = (name: string, text: string) => files.writeFileString(root + '/' + name, text);
  const added = ['a.txt', 'b.txt', 'c.txt'];

  yield* runGit(root, ['init', '-q', '-b', 'main']);
  yield* write('base.txt', 'base\n');
  yield* write('kept.txt', 'kept\n');
  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Base']);
  yield* runGit(root, ['branch', 'other']);
  yield* runGit(root, ['switch', '-qc', 'feature']);

  yield* Effect.forEach(added, (name) => write(name, 'staged\n'));
  yield* runGit(root, ['add', '.']);
  yield* Effect.forEach(added, (name) => write(name, 'edited ' + name + '\n'));

  yield* write('.git/info/attributes', 'a.txt filter=meanwhile\n');
  yield* runGit(root, ['config', 'filter.meanwhile.clean', command + '; cat']);

  return root;
});

/** Puts the file back when a failed read closes the snapshot. */
const putBack = (path: string, text: string) =>
  Effect.updateService(FileSystem.FileSystem, (files) => ({
    ...files,
    open: (opened, options) =>
      Effect.tap(files.open(opened, options), () =>
        Effect.addFinalizer(() => Effect.orDie(files.writeFileString(path, text))),
      ),
  }));

it.effect('reads the changes again when a file goes after Git listed it', () =>
  Effect.gen(function* () {
    const root = yield* createBranch('rm -f b.txt');
    const review = yield* readReview(root);
    const pages = yield* Effect.forEach(review.files, ({ first }) => review.readPage(first));

    const shown = pages.map((page) =>
      page.split('\n').filter((line) => /^(?:diff|\+[^+])/u.test(line)),
    );

    expect(shown).toEqual([
      ['diff --git a/a.txt b/a.txt', '+edited a.txt'],
      ['diff --git a/c.txt b/c.txt', '+edited c.txt'],
    ]);

    expect(yield* review.findChanges).toEqual({ files: [], added: 0 });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('reads the changes again when the file is back as it was', () =>
  Effect.gen(function* () {
    // Making the folder succeeds once, so the file goes in the first read only.
    const root = yield* createBranch('mkdir .git/gone && rm b.txt');

    const review = yield* readReview(root).pipe(putBack(root + '/b.txt', 'edited b.txt\n'));

    expect(review.files.map(({ path }) => path)).toEqual(['a.txt', 'b.txt', 'c.txt']);
    expect(yield* review.findChanges).toEqual({ files: [], added: 0 });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('reads the changes again when a file that was only touched is back', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;

    // Git reads a.txt for other commands too, which must not make the file go before it is listed.
    const isWholeDiff = "ps -ww -o args= -p $PPID | grep -q -e '--find-renames --no-abbrev'";
    const root = yield* createBranch(isWholeDiff + ' && mkdir .git/gone && rm kept.txt');

    // Git reads a.txt before kept.txt only when the base has both.
    yield* runGit(root, ['commit', '-qm', 'Staged']);
    yield* runGit(root, ['branch', '-f', 'main']);
    yield* files.utimes(root + '/kept.txt', 1, 1);

    const review = yield* readReview(root).pipe(putBack(root + '/kept.txt', 'kept\n'));

    expect(yield* files.exists(root + '/.git/gone')).toBe(true);
    expect(review.files.map(({ path }) => path)).toEqual(['a.txt', 'b.txt', 'c.txt']);
    expect(yield* review.findChanges).toEqual({ files: [], added: 0 });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('names the branch that is there when it reads again', () =>
  Effect.gen(function* () {
    const root = yield* createBranch('git switch -q --discard-changes other');
    const review = yield* readReview(root);

    expect(review.branch).toBe('other');
    expect(review.place.branch).toBe('refs/heads/other');
    expect(review.files).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { when: 'at once', command: 'true', expected: 1 },
  { when: 'soon while files change', command: 'echo >> notes.txt', expected: 3 },
])('says $when that it cannot read a broken repository', ({ command, expected }) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* createBranch(command);
    const object = yield* runGit(root, ['rev-parse', 'main:base.txt']);
    let tries = 0;

    // A file that was only touched is no reason to read again.
    yield* files.utimes(root + '/kept.txt', 1, 1);
    yield* files.remove(root + '/base.txt');
    yield* files.remove(root + '/.git/objects/' + object.slice(0, 2) + '/' + object.slice(2));

    const load = readReview(root).pipe(
      Effect.updateService(FileSystem.FileSystem, () => ({
        ...files,
        open: (path, options) => {
          tries += path.endsWith('/snapshot') ? 1 : 0;

          return files.open(path, options);
        },
      })),
    );

    expect((yield* Effect.flip(load)).message).toBe('Cannot read Git diff.');
    expect(tries).toBe(expected);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('stops when the load is cancelled as it reads again', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* createBranch('rm -f b.txt');
    const directory = yield* files.makeTempDirectoryScoped();
    const again = yield* Deferred.make<undefined>();
    let tries = 0;

    const load = yield* readReview(root).pipe(
      Effect.scoped,
      Effect.updateService(FileSystem.FileSystem, () => ({
        ...files,
        makeTempDirectoryScoped: () => files.makeTempDirectoryScoped({ directory }),
        open: (path, options) => {
          tries += path.endsWith('/snapshot') ? 1 : 0;

          return tries === 2
            ? Effect.andThen(Deferred.succeed(again, undefined), Effect.never)
            : files.open(path, options);
        },
      })),
      Effect.forkChild,
    );

    yield* Deferred.await(again);
    yield* Fiber.interrupt(load);

    expect(Exit.hasInterrupts(yield* Fiber.await(load))).toBe(true);
    expect(tries).toBe(2);
    expect(yield* files.readDirectory(directory)).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
