import { randomUUID } from 'node:crypto';

import { NodeServices } from '@effect/platform-node';
import { ConfigProvider, Effect, FileSystem, Layer } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { makeT3 } from '../../src/core/t3/t3.ts';
import type { T3 } from '../../src/core/t3/t3.ts';
import { startT3 } from './fakeT3.ts';

export const platform = Layer.merge(NodeServices.layer, FetchHttpClient.layer);

const minute = 60_000;

/** Starts a T3, and what Lagotto needs to connect to it. */
export const startLagotto = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const server = yield* startT3;
  const data = yield* files.makeTempDirectoryScoped();

  const makeWith = (openedPause: number) =>
    makeT3(data, { pause: 0, openedPause }).pipe(
      Effect.provide(
        ConfigProvider.layer(ConfigProvider.fromUnknown({ T3CODE_HOME: server.home })),
      ),
    );

  const make = makeWith(0);

  /** Makes a code in T3 and gives it to Lagotto. */
  const connect = (t3: T3) =>
    Effect.suspend(() => {
      const made = randomUUID();

      server.codes.add(made);

      return t3.connect(made);
    });

  /** Keeps what it found for a minute. */
  const makeSlow = makeWith(minute);

  return { server, data, files, make, makeSlow, connect, t3: yield* make };
});
