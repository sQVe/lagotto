import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { createFixture } from '../../scripts/fixture.ts';
import { host } from '../../src/app/host.ts';
import type { ReadingPlace } from '../../src/core/review.ts';
import { makeFolders } from '../hosts/makeFolders.ts';
import { windowsOf } from '../hosts/windowsOf.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const placeIn = (path: string): ReadingPlace => ({
  files: [{ path, status: 'M' }],
  index: 0,
  isInside: true,
  past: 40,
  page: 0,
  lines: [],
  rows: [],
  below: [],
});

it.live('opens a review at its last place after a restart, but not at that of a trial', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const folders = yield* makeFolders;

    yield* createFixture(root);

    /** Starts Lagotto again, leaves the review somewhere and says where it had opened. */
    const visit = Effect.fnUntraced(function* (path: string, isTrial: boolean) {
      const inWindow = windowsOf(yield* host(root, folders, isTrial));

      return yield* inWindow((client) =>
        Effect.gen(function* () {
          const { place } = yield* client.readReview({});

          yield* client.savePlace({ place: placeIn(path) });

          return place?.files[0]?.path;
        }),
      );
    });

    expect(yield* visit('a.ts', false)).toBeUndefined();
    expect(yield* visit('b.ts', false)).toBe('a.ts');
    expect(yield* visit('trial.ts', true)).toBe('b.ts');
    expect(yield* visit('c.ts', false)).toBe('b.ts');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
