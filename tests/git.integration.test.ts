import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { createFixture } from '../scripts/fixture.ts';
import { readReview } from '../src/core/git.ts';

it.effect('reviews the whole branch without staging untracked files', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const before = yield* files.readFile(root + '/.git/index');
    const review = yield* readReview(root);
    expect(review.branch).toBe('feature');

    const paths = review.files.map((file) => file.path).toSorted();
    expect(paths).toEqual(['README.md', 'guide.md', 'long.txt', 'notes draft.txt', 'src/main.ts']);

    const pages = yield* Effect.forEach(review.files, (file) =>
      Effect.forEach(file.pages, (_, i) => review.readPage(file.first + i)),
    );

    const patches = pages.flat().join('\n');
    expect(patches).toContain('+Committed');
    expect(patches).toContain('+Working tree');
    expect(patches).toContain('+Untracked');
    expect(patches).toContain('rename from manual.md');
    expect(patches).toContain('+Line 2000');
    expect(yield* files.readFile(root + '/.git/index')).toEqual(before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('explains a non-repository', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    expect((yield* Effect.flip(readReview(root))).message).toContain('not a Git repository');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('prefers the remote default over local main and ignores files outside the review', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const remote = root + '/.git/refs/remotes/origin';
    yield* files.makeDirectory(remote, { recursive: true });
    const tip = yield* files.readFileString(root + '/.git/refs/heads/feature');
    yield* files.writeFileString(remote + '/trunk', tip);
    yield* files.writeFileString(remote + '/HEAD', 'ref: refs/remotes/origin/trunk\n');
    yield* files.writeFileString(root + '/.git/info/exclude', 'notes*\n');
    const review = yield* readReview(root + '/src');
    expect(review.base).toBe('origin/trunk');
    expect(review.files.map((file) => file.path)).toEqual(['README.md', 'guide.md']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reports a missing base instead of an empty review', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.remove(root + '/.git/refs/heads/main');
    const error = yield* Effect.flip(readReview(root));
    expect(error.message).toContain('No common base found with main');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('keeps both halves of a type change with the right path', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.remove(root + '/README.md');
    yield* files.symlink('guide.md', root + '/README.md');
    const review = yield* readReview(root);
    const changed = review.files.find((file) => file.path === 'README.md');
    const renamed = review.files.find((file) => file.path === 'guide.md');

    if (!changed || !renamed) {
      throw new Error('Missing change');
    }

    expect(yield* review.readPage(changed.first)).toContain('-# Example');
    expect(yield* review.readPage(changed.first + 1)).toContain('+guide.md');
    expect(yield* review.readPage(renamed.first)).toContain('rename from manual.md');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reconstructs both sides across page boundaries without losing Unicode or tabs', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const content = Array.from({ length: 350 }, (_, index) => '🦊\t' + index);
    yield* files.writeFileString(root + '/README.md', content.join('\n'));
    const review = yield* readReview(root);
    const file = review.files.find((item) => item.path === 'README.md');

    if (!file) {
      throw new Error('Missing README');
    }

    const pages = yield* Effect.forEach(file.pages, (_, index) =>
      review.readPage(file.first + index),
    );

    const lines = pages.flatMap((page) =>
      page
        .split('\n')
        .filter((line) => line.startsWith('+🦊'))
        .map((line) => line.slice(1)),
    );

    expect(lines).toEqual(content);
    expect(pages[0]).toContain('-# Example');
    expect(pages.at(-1)).toContain('No newline at end of file');
  }).pipe(Effect.provide(NodeServices.layer)),
);
