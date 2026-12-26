import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { savedReviews } from './openedReviews.ts';

const repository = '/code/one/.git';
const topic = { repository, branch: 'refs/heads/topic', folder: '/code/one', state: 'a' };

const onBranch = { name: 'topic', isDetached: false, folder: '/code/one' };

const prepare = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const data = yield* files.makeTempDirectoryScoped();

  return { files, data, reviews: savedReviews(data) };
});

it.effect('knows when a branch was last opened, also in another folder', () =>
  Effect.gen(function* () {
    const { data, reviews } = yield* prepare;

    yield* reviews.remember({ ...topic, opened: 1000 });
    yield* reviews.remember({ ...topic, folder: '/code/two', opened: 3000, state: 'b' });
    // Another window can be slower.
    yield* reviews.remember({ ...topic, opened: 2000 });

    const find = yield* savedReviews(data).read;

    expect(find(repository, onBranch)).toMatchObject({ opened: 3000, state: 'b' });
    expect(find(repository, { ...onBranch, name: 'other' })).toBeUndefined();
    expect(find('/code/two/.git', onBranch)).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('tells worktrees without a branch apart by their folders', () =>
  Effect.gen(function* () {
    const { reviews } = yield* prepare;

    yield* reviews.remember({
      repository,
      branch: '',
      folder: '/code/try',
      opened: 1000,
      state: 'a',
    });

    yield* reviews.remember({
      repository,
      branch: '',
      folder: '/code/trial',
      opened: 2000,
      state: 'a',
    });

    const find = yield* reviews.read;
    const detached = { name: 'try', isDetached: true, folder: '/code/try' };

    expect(find(repository, detached)).toMatchObject({ opened: 1000 });

    expect(find(repository, { ...detached, folder: '/code/trial' })).toMatchObject({
      opened: 2000,
    });

    expect(find(repository, { ...detached, isDetached: false })).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each([
  ['the first format', 'openedReviewsVersion1.json', 1000],
  ['a damaged file as empty', undefined, undefined],
] as const)('reads %s', ([, fixture, seen]) =>
  Effect.gen(function* () {
    const { files, data, reviews } = yield* prepare;

    const saved =
      fixture === undefined ? '{' : yield* files.readFileString('src/core/fixtures/' + fixture);

    yield* files.writeFileString(data + '/opened.json', saved);

    const find = yield* reviews.read;
    expect(find(repository, onBranch)?.opened).toBe(seen);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('forgets the branches that were opened longest ago once there are very many', () =>
  Effect.gen(function* () {
    const { files, data, reviews } = yield* prepare;

    const many = Array.from({ length: 1000 }, (_, index) => ({
      ...topic,
      branch: 'refs/heads/' + index,
      opened: index,
    }));

    yield* files.writeFileString(
      data + '/opened.json',
      JSON.stringify({ version: 1, reviews: many }),
    );

    yield* reviews.remember({ ...topic, opened: 5000 });

    const find = yield* reviews.read;
    expect(find(repository, onBranch)).toMatchObject({ opened: 5000 });
    expect(find(repository, { ...onBranch, name: '0' })).toBeUndefined();
    expect(find(repository, { ...onBranch, name: '1' })).toMatchObject({ opened: 1 });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
