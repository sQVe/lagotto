import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { savedReviews } from './openedReviews.ts';

// Lets Vitest's `--changed` see files this test reads without importing them.
import.meta.glob('./fixtures/*.json', { query: '?raw' });

const repository = '/code/one/.git';
const topic = { repository, branch: 'refs/heads/topic', folder: '/code/one', state: 'a' };

const prepare = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const data = yield* files.makeTempDirectoryScoped();

  return { files, data, reviews: savedReviews(data, false) };
});

it.effect('knows when a branch was last opened, also in another folder', () =>
  Effect.gen(function* () {
    const { data, reviews } = yield* prepare;

    yield* reviews.remember({ ...topic, opened: 1000 });
    yield* reviews.remember({ ...topic, folder: '/code/two', opened: 3000, state: 'b' });
    // Another window can be slower.
    yield* reviews.remember({ ...topic, opened: 2000 });

    const { find } = yield* savedReviews(data, false).read;

    expect(find(topic)).toMatchObject({ opened: 3000, state: 'b' });
    expect(find({ ...topic, branch: 'refs/heads/other' })).toBeUndefined();
    expect(find({ ...topic, repository: '/code/two/.git' })).toBeUndefined();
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

    const { find } = yield* reviews.read;
    const detached = { repository, branch: '', folder: '/code/try' };

    expect(find(detached)).toMatchObject({ opened: 1000 });

    expect(find({ ...detached, folder: '/code/trial' })).toMatchObject({
      opened: 2000,
    });

    expect(find({ ...detached, branch: 'refs/heads/try' })).toBeUndefined();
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

    const { find, problem } = yield* reviews.read;
    expect(find(topic)?.opened).toBe(seen);
    expect(problem === undefined).toBe(fixture !== undefined);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('keeps the visits of a trial only until it ends', () =>
  Effect.gen(function* () {
    const { data, reviews } = yield* prepare;
    const other = { ...topic, branch: 'refs/heads/other', folder: '/code/two' };

    yield* reviews.remember({ ...topic, opened: 1000 });
    yield* reviews.remember({ ...other, opened: 2000 });

    const trial = savedReviews(data, true);

    yield* trial.remember({ ...topic, opened: 3000 });
    expect((yield* trial.read).latest.map(({ opened }) => opened)).toEqual([3000, 2000]);
    expect((yield* trial.read).find(topic)?.opened).toBe(3000);

    const { latest } = yield* savedReviews(data, false).read;
    expect(latest.map(({ opened }) => opened)).toEqual([2000, 1000]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('knows the review before the one in a folder', () =>
  Effect.gen(function* () {
    const { reviews } = yield* prepare;
    const other = { ...topic, branch: 'refs/heads/other' };

    yield* reviews.remember({ ...topic, opened: 3000 });
    expect((yield* reviews.read).before('/code/one')).toBeUndefined();

    yield* reviews.remember({ ...other, folder: '/code/two', opened: 2000 });

    yield* reviews.remember({
      ...topic,
      branch: 'refs/heads/old',
      folder: '/code/old',
      opened: 1000,
    });

    const { before } = yield* reviews.read;
    expect(before('/code/one')).toMatchObject({ folder: '/code/two' });
    expect(before('/code/two')).toMatchObject({ folder: '/code/one' });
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

    const { find } = yield* reviews.read;
    expect(find(topic)).toMatchObject({ opened: 5000 });
    expect(find({ ...topic, branch: 'refs/heads/0' })).toBeUndefined();
    expect(find({ ...topic, branch: 'refs/heads/1' })).toMatchObject({ opened: 1 });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
