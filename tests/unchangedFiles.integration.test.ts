import { writeFileSync } from 'node:fs';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const lines = Array.from({ length: 250 }, (_, index) => 'line ' + (index + 1));

const open = Effect.fn('open')(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const write = (name: string, text: string) => files.writeFileString(root + '/' + name, text);

  yield* runGit(root, ['init', '-q', '-b', 'main']);
  yield* runGit(root, ['config', 'user.name', 'Lagotto']);
  yield* runGit(root, ['config', 'user.email', 'fixture@example.invalid']);
  yield* runGit(root, ['config', 'commit.gpgSign', 'false']);
  yield* files.makeDirectory(root + '/lib');
  yield* write('changed.ts', 'one\n');
  yield* write('old name.ts', lines.join('\n'));
  yield* write('lib/long é.ts', lines.join('\n') + '\n');
  yield* write('lib/ending.ts', '-- a\n@@ b');
  yield* write('lib/empty.ts', '');
  yield* write('changed.test.ts', 'test\n');
  yield* write('lib/binary.ts', 'a\0b');
  // Names that are not valid text, which would read as the same one.

  for (const byte of ['\xe8', '\xe9']) {
    writeFileSync(Buffer.from(root + '/lib/' + byte + '.ts', 'latin1'), byte);
  }

  yield* files.symlink('changed.ts', root + '/lib/link.ts');
  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Base']);
  yield* runGit(root, ['switch', '-qc', 'feature']);
  yield* write('changed.ts', 'two\n');
  yield* write('added.ts', 'new\n');
  yield* runGit(root, ['mv', 'old name.ts', 'new name.ts']);

  return { review: yield* readReview(root), write };
});

it.effect('finds only the files that the review leaves alone', () =>
  Effect.gen(function* () {
    const { review } = yield* open();

    expect((yield* review.findUnchanged('ts')).toSorted()).toEqual([
      'changed.test.ts',
      'lib/binary.ts',
      'lib/empty.ts',
      'lib/ending.ts',
      'lib/long é.ts',
    ]);

    expect(yield* review.findUnchanged('long')).toEqual(['lib/long é.ts']);
    expect(yield* review.findUnchanged(' ')).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('finds the test of a changed file, and the changed code of a test', () =>
  Effect.gen(function* () {
    const { review } = yield* open();

    expect(yield* review.findRelated('changed.ts')).toEqual(['changed.test.ts']);
    expect(yield* review.findRelated('changed.test.ts')).toEqual(['changed.ts']);
    expect(yield* review.findRelated('added.ts')).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('opens a file as pages of unchanged lines, beside those of the review', () =>
  Effect.gen(function* () {
    const { review, write } = yield* open();

    // A later edit must not reach the open review.
    yield* write('lib/long é.ts', 'edited\n');

    const own = yield* review.readPage(0);
    const file = yield* review.openUnchanged('lib/long é.ts');

    const pages = yield* Effect.forEach(file.pages, (_, page) =>
      review.readPage(file.first + page),
    );

    expect(file.pages).toEqual([96, 96, 58]);

    const text = pages
      .join('')
      .split('\n')
      .filter((line) => line.startsWith(' '));

    expect(text).toEqual(lines.map((line) => ' ' + line));
    expect(pages[1]).toContain('@@ -97,96 +97,96 @@');

    const ending = yield* review.openUnchanged('lib/ending.ts');

    expect(yield* review.readPage(ending.first)).toContain(
      '@@ -1,2 +1,2 @@\n -- a\n @@ b\n\\ No newline at end of file\n',
    );

    // The pages that were there before keep their numbers, and a file is only added once.
    expect(yield* review.readPage(0)).toBe(own);
    expect(yield* review.readPage(file.first)).toBe(pages[0]);
    expect(yield* review.openUnchanged('lib/long é.ts')).toBe(file);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says why a file does not open', () =>
  Effect.gen(function* () {
    const { review } = yield* open();
    const why = (path: string) => Effect.map(Effect.flip(review.openUnchanged(path)), String);

    expect(yield* why('lib/binary.ts')).toContain('not text');
    expect(yield* why('changed.ts')).toContain('not in the base');
    expect(yield* why('../outside.ts')).toContain('not in the base');

    const empty = yield* review.openUnchanged('lib/empty.ts');

    expect(yield* review.readPage(empty.first)).toContain('This file is empty.');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reads the lines of a file that did not change, also when it was not opened', () =>
  Effect.gen(function* () {
    const { review, write } = yield* open();

    const first = yield* review.readUnchanged('lib/long é.ts');

    // Its lines are those that the reader sees, not those of a later edit.
    yield* write('lib/long é.ts', 'edited\n');

    const again = yield* review.readUnchanged('lib/long é.ts');

    expect(first.new.slice(0, 2)).toEqual(['line 1', 'line 2']);
    expect(again.new).toEqual(first.new);
    expect(again.new).toHaveLength(250);
  }).pipe(Effect.provide(NodeServices.layer)),
);
