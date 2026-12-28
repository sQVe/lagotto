import { randomUUID } from 'node:crypto';

import { NodeServices } from '@effect/platform-node';
import { ConfigProvider, Effect, FileSystem, Layer } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { makeT3 } from '../../src/core/t3/t3.ts';
import type { T3 } from '../../src/core/t3/t3.ts';
import { startT3 } from './fakeT3.ts';

export const platform = Layer.merge(NodeServices.layer, FetchHttpClient.layer);

/** Starts a T3, and what Lagotto needs to connect to it. */
export const startLagotto = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const server = yield* startT3;
  const data = yield* files.makeTempDirectoryScoped();

  const make = makeT3(data, { pause: 0 }).pipe(
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ T3CODE_HOME: server.home }))),
  );

  /** Makes a code in T3 and gives it to Lagotto. */
  const connect = (t3: T3) =>
    Effect.suspend(() => {
      const made = randomUUID();

      server.codes.add(made);

      return t3.connect(made);
    });

  return { server, data, files, make, connect, t3: yield* make };
});
