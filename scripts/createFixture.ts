import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Console, Effect, FileSystem } from 'effect';

import { createFixture } from './fixture.ts';

const main = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectory({ prefix: 'lagotto-' });

  yield* createFixture(root).pipe(
    Effect.onError(() => files.remove(root, { recursive: true }).pipe(Effect.orDie)),
  );

  yield* Console.log(root);
}).pipe(Effect.provide(NodeServices.layer));

NodeRuntime.runMain(main);
