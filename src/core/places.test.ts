import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { savedPlaces } from './places.ts';
import type { ReadingPlace } from './review.ts';

const topic = { repository: '/code/one/.git', branch: 'refs/heads/topic' };

const placeIn = (path: string): ReadingPlace => ({
  files: [{ path, status: 'M' }],
  index: 0,
  isInside: true,
  past: 40.5,
  page: 0,
  lines: [
    { side: 'right', number: 7, text: 'seven', isChanged: true, offset: 0, top: 3, start: 0 },
  ],
  rows: [],
  below: [],
});

const prepare = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const data = yield* files.makeTempDirectoryScoped();

  return { files, data };
});

it.effect('knows the last place in each branch after a restart', () =>
  Effect.gen(function* () {
    const { data } = yield* prepare;
    const places = savedPlaces(data, false);

    yield* places.remember(topic, placeIn('a.ts'));
    yield* places.remember({ ...topic, branch: 'refs/heads/other' }, placeIn('b.ts'));
    yield* places.remember(topic, placeIn('c.ts'));

    const { find } = savedPlaces(data, false);

    expect(yield* find(topic)).toEqual(placeIn('c.ts'));
    expect(yield* find({ ...topic, branch: 'refs/heads/other' })).toEqual(placeIn('b.ts'));
    expect(yield* find({ ...topic, repository: '/code/two/.git' })).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('keeps the places of a trial only until it ends', () =>
  Effect.gen(function* () {
    const { data } = yield* prepare;

    yield* savedPlaces(data, false).remember(topic, placeIn('a.ts'));

    const trial = savedPlaces(data, true);

    expect(yield* trial.find(topic)).toEqual(placeIn('a.ts'));
    yield* trial.remember(topic, placeIn('b.ts'));
    expect(yield* trial.find(topic)).toEqual(placeIn('b.ts'));
    expect(yield* savedPlaces(data, false).find(topic)).toEqual(placeIn('a.ts'));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('knows the last review after a restart, but not that of a trial', () =>
  Effect.gen(function* () {
    const { data } = yield* prepare;
    const places = savedPlaces(data, false);
    const last = { ...topic, folder: '/code/one' };

    expect(yield* places.last).toEqual({});
    yield* places.wentTo(last);
    yield* places.remember(topic, placeIn('a.ts'));
    yield* savedPlaces(data, true).wentTo({ ...last, folder: '/code/trial' });

    expect(yield* savedPlaces(data, false).last).toEqual({ review: last });

    yield* places.wentTo({ ...last, folder: '/code/two' });
    expect(yield* places.find(topic)).toEqual(placeIn('a.ts'));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('knows the window after a restart, but not that of a trial', () =>
  Effect.gen(function* () {
    const { data } = yield* prepare;
    const places = savedPlaces(data, false);
    const window = { x: 10, y: 40, width: 1000, height: 700, isMaximized: false };
    const last = { ...topic, folder: '/code/one' };

    expect(yield* places.window).toBeUndefined();
    yield* places.leaveWindow(window);
    yield* places.wentTo(last);
    yield* places.remember(topic, placeIn('a.ts'));
    yield* savedPlaces(data, true).leaveWindow({ ...window, x: 500 });

    const { window: saved, last: review } = savedPlaces(data, false);

    expect(yield* saved).toEqual(window);
    expect(yield* review).toEqual({ review: last });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('leaves a damaged file alone when only the window moves', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const { data } = yield* prepare;
    const places = savedPlaces(data, false);

    yield* files.makeDirectory(data, { recursive: true });
    yield* files.writeFileString(data + '/places.json', '{');
    yield* places.leaveWindow({ x: 10, y: 40, width: 1000, height: 700, isMaximized: false });

    expect((yield* places.last).problem).toContain('are damaged');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each([
  ['the first format', 'placesVersion1.json', 'a.ts', undefined],
  ['the second format', 'placesVersion2.json', 'a.ts', '/code/one'],
  ['the current format', 'placesVersion3.json', 'a.ts', '/code/one'],
  ['a damaged file as empty', undefined, undefined, undefined],
] as const)('reads %s', ([, fixture, path, folder]) =>
  Effect.gen(function* () {
    const { files, data } = yield* prepare;

    const saved =
      fixture === undefined ? '{' : yield* files.readFileString('src/core/fixtures/' + fixture);

    yield* files.writeFileString(data + '/places.json', saved);

    const places = savedPlaces(data, false);
    const place = yield* places.find(topic);

    expect(place?.files[0]?.path).toBe(path);
    const last = yield* places.last;

    expect(last.review?.folder).toBe(folder);
    expect(last.problem === undefined).toBe(fixture !== undefined);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('forgets the places that were left longest ago once there are very many', () =>
  Effect.gen(function* () {
    const { files, data } = yield* prepare;

    const reviews = Array.from({ length: 1000 }, (_, index) => ({
      ...topic,
      branch: 'refs/heads/' + index,
      at: 1000 - index,
      place: placeIn('a.ts'),
    }));

    yield* files.writeFileString(data + '/places.json', JSON.stringify({ version: 1, reviews }));

    const { remember, find } = savedPlaces(data, false);

    yield* TestClock.setTime(2000);
    yield* remember(topic, placeIn('b.ts'));
    expect(yield* find(topic)).toEqual(placeIn('b.ts'));
    expect(yield* find({ ...topic, branch: 'refs/heads/998' })).toBeDefined();
    expect(yield* find({ ...topic, branch: 'refs/heads/999' })).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('keeps a later place that another window saved meanwhile', () =>
  Effect.gen(function* () {
    const { data } = yield* prepare;
    const { remember, find } = savedPlaces(data, false);

    yield* TestClock.setTime(2000);
    yield* remember(topic, placeIn('later.ts'));
    yield* TestClock.setTime(1000);
    yield* remember(topic, placeIn('earlier.ts'));
    expect(yield* find(topic)).toEqual(placeIn('later.ts'));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
