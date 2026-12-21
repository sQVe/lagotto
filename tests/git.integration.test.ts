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

    const patches = review.files.map((file) => file.patch).join('\n');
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
    expect(changed?.patch).toContain('-# Example');
    expect(changed?.patch).toContain('+guide.md');
    expect(renamed?.patch).toContain('rename from manual.md');
  }).pipe(Effect.provide(NodeServices.layer)),
);
