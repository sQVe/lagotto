import { Effect, FileSystem } from 'effect';

/** The folders in which the app keeps its data and settings, until the test ends. */
export const makeFolders = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;

  return {
    data: yield* files.makeTempDirectoryScoped(),
    config: yield* files.makeTempDirectoryScoped(),
  };
});
