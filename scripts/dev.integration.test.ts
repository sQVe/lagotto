import { dirname, resolve } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schedule } from 'effect';
import { ChildProcess } from 'effect/process';

// Lets Vitest's `--changed` see files this test starts without importing them.
import.meta.glob('./dev.ts');

/** Opens like the app, and ends by itself if the runner forgets it. */
const opening = `
import { rmSync, writeFileSync } from 'node:fs';

writeFileSync('snapshot', '');
setTimeout(() => process.exit(1), 60_000);
`;

/** Cleans up on the first signal and ends at once on the second, like Electron. */
const tidyApp =
  opening +
  `
let stopping = false;
let answers = 0;

// The launcher sends this one back, after every signal that it got before.
const askLauncher = () => process.kill(process.ppid, 'SIGUSR2');

process.on('SIGTERM', () => {
  if (stopping) {
    process.exit(1);
  }

  stopping = true;
  askLauncher();
});

process.on('SIGUSR2', () => {
  answers += 1;

  // Signals that wait together arrive in any order, so the first answer can overtake a SIGTERM.
  if (answers === 1) {
    askLauncher();

    return;
  }

  rmSync('snapshot');
  process.exit(0);
});
`;

const stuckApp = opening + "process.on('SIGTERM', () => undefined);\n";

const start = Effect.fn('start')(function* (app: string) {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.makeTempDirectoryScoped();
  const macFolder = folder + '/Electron.app/Contents/MacOS';

  yield* files.makeDirectory(folder + '/src/app', { recursive: true });
  yield* files.writeFileString(folder + '/src/app/main.ts', app);
  yield* files.writeFileString(folder + '/src/app/hostProcess.ts', '');
  yield* files.writeFileString(folder + '/src/app/preload.ts', '');

  // Electron's own launcher runs Node in place of Electron.
  yield* files.makeDirectory(macFolder, { recursive: true });
  yield* files.symlink(process.execPath, macFolder + '/Electron');
  yield* files.symlink(process.execPath, folder + '/electron');

  const tools = [resolve('node_modules/.bin'), dirname(process.execPath), process.env.PATH ?? ''];

  const runner = yield* ChildProcess.make(
    process.execPath,
    [resolve('scripts/dev.ts'), '--desktop'],
    {
      cwd: folder,
      extendEnv: true,
      env: { ELECTRON_OVERRIDE_DIST_PATH: folder, PATH: tools.join(':') },
      stdout: 'ignore',
      stderr: 'inherit',
      forceKillAfter: '1 second',
    },
  );

  const snapshot = files.exists(folder + '/snapshot');

  yield* snapshot.pipe(
    Effect.repeat({ until: (found) => found, schedule: Schedule.spaced('50 millis') }),
    Effect.timeout('20 seconds'),
  );

  process.kill(runner.pid, 'SIGINT');

  return { exitCode: runner.exitCode.pipe(Effect.timeout('20 seconds')), snapshot };
});

it.live(
  'lets the app clean up when the runner is stopped',
  () =>
    Effect.gen(function* () {
      const { exitCode, snapshot } = yield* start(tidyApp);

      yield* exitCode;

      expect(yield* snapshot).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);

it.live(
  'ends an app that does not answer when the runner is stopped',
  () =>
    Effect.gen(function* () {
      const { exitCode } = yield* start(stuckApp);

      expect(yield* exitCode).toBe(130);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);
