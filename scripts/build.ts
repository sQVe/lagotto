import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Effect, FileSystem } from 'effect';
import { build } from 'vite-plus';

import { compileProcesses } from './compile.ts';
import { claim, runFolder } from './lock.ts';
import { RunError } from './runError.ts';
import { buildFolder, recordBuild } from './version.ts';

const compilePage = () =>
  build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: buildFolder + '/page',
      // The page may load files, but no fonts from an address that holds them.
      assetsInlineLimit: 0,
      // Large files cost little here, because they come from the disk.
      chunkSizeWarningLimit: Infinity,
    },
    worker: { format: 'es' },
  });

const compileAll = Effect.tryPromise({
  try: async () => {
    await compileProcesses(buildFolder);
    await compilePage();
  },
  catch: (error) => new RunError({ message: String(error) }),
});

const main = Effect.gen(function* () {
  // `pnpm start` holds the lock itself while it waits for the build.
  if (!process.argv.includes('--locked')) {
    const files = yield* FileSystem.FileSystem;

    yield* files.makeDirectory(runFolder, { recursive: true });
    // An open window still loads files of the last build.
    yield* claim(runFolder + '/desktop.lock');
  }

  yield* recordBuild(compileAll);
}).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

// A closing terminal can send SIGHUP more than once, and `runMain` handles only SIGINT and SIGTERM.
process.on('SIGHUP', () => {
  process.kill(process.pid, 'SIGTERM');
});

NodeRuntime.runMain(main);
