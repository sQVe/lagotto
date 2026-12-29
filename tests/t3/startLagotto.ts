import { randomUUID } from 'node:crypto';

import { NodeServices } from '@effect/platform-node';
import { ConfigProvider, Effect, FileSystem, Layer } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { makeT3 } from '../../src/core/t3/t3.ts';
import type { T3 } from '../../src/core/t3/t3.ts';
import { startT3 } from './fakeT3.ts';
import type { FakeT3 } from './fakeT3.ts';

export const platform = Layer.merge(NodeServices.layer, FetchHttpClient.layer);

/** Connects to the T3 of another computer with a link that it made. */
export const connectOther = (t3: T3, other: FakeT3): ReturnType<T3['connect']> =>
  Effect.suspend(() => {
    const made = randomUUID();

    other.codes.add(made);

    return t3.connect(
      'https://app.t3.codes/pair?host=' + encodeURIComponent(other.origin) + '#token=' + made,
      true,
    );
  });

/** Starts a T3, and what Lagotto needs to connect to it. */
export const startLagotto = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const server = yield* startT3;
  const data = yield* files.makeTempDirectoryScoped();

  const make = makeT3(data, 0).pipe(
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ T3CODE_HOME: server.home }))),
  );

  /** Makes a code in T3 and gives it to Lagotto. */
  const connect = (t3: T3) =>
    Effect.suspend(() => {
      const made = randomUUID();

      server.codes.add(made);

      return t3.connect(made, false);
    });

  return { server, data, files, make, connect, t3: yield* make };
});
