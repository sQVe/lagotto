import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// The entry of the whole package takes longer to read than everything else here.
import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { Console, Effect, FileSystem, Option } from 'effect';
import { ChildProcess } from 'effect/process';

import { sendFolder } from '../src/app/desktop/sentFolder.ts';
import { runElectron } from './electron.ts';
import { claim, isHeld, runFolder } from './lock.ts';
import { RunError } from './runError.ts';
import { buildFolder, isBuilt } from './version.ts';

const { values } = parseArgs({ options: { repo: { type: 'string' }, open: { type: 'string' } } });
const root = values.repo === undefined ? undefined : resolve(values.repo);
/** The folder to show in the window that is open, or in a new one. */
const sent = values.open === undefined ? undefined : resolve(values.open);
const lock = runFolder + '/desktop.lock';
const log = runFolder + '/open.log';

/** Runs apart from this one, because reading the tools for it would hold up every start. */
const build = Effect.gen(function* () {
  yield* Console.log('Building Lagotto');

  const script = join(import.meta.dirname, 'build.ts');

  const child = yield* ChildProcess.make(process.execPath, [script, '--locked'], {
    stdout: 'inherit',
    stderr: 'inherit',
  });

  const code = yield* child.exitCode;

  return yield* code === 0
    ? Effect.void
    : new RunError({ message: 'The build failed with code ' + code });
});

const run = Effect.gen(function* () {
  // The window has the same state as in development, so only one of them can run.
  yield* claim(lock);

  if (!(yield* isBuilt)) {
    yield* build;
  }

  yield* runElectron(buildFolder + '/main.mjs', { LAGOTTO_URL: undefined, LAGOTTO_REPO: root });
}).pipe(Effect.scoped);

/** Starts Lagotto apart from the program that sent the folder, which can end before it. */
const startApart = () => {
  // Nobody sees its terminal.
  const output = openSync(log, 'w');

  const runner = spawn(process.execPath, [import.meta.filename], {
    detached: true,
    stdio: ['ignore', output, output],
  });

  runner.unref();

  return { hasEnded: () => runner.exitCode !== null || runner.signalCode !== null };
};

const sayWhy: Effect.Effect<void, RunError, FileSystem.FileSystem> = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;

  yield* Console.error(yield* Effect.orElseSucceed(files.readFileString(log), () => ''));

  return yield* new RunError({ message: 'Lagotto did not start.' });
});

/** Waits until a window takes the folder, and starts one when there is none. */
const handOver = Effect.fn('handOver')(function* (folder: string) {
  const { isWaiting } = yield* Effect.acquireRelease(
    Effect.sync(() => sendFolder(runFolder, folder)),
    ({ takeBack }) => Effect.sync(takeBack),
  );

  let started: ReturnType<typeof startApart> | undefined;

  while (isWaiting()) {
    // Read this first: a runner that ends gives its lock back before that.
    const hasEnded = started?.hasEnded() === true;

    // Of two that start at once, one ends and leaves the folder to the other.
    if (!(yield* isHeld(lock)) && isWaiting()) {
      if (hasEnded) {
        yield* sayWhy;
      }

      started ??= startApart();
    }

    yield* Effect.sleep('50 millis');
  }
}, Effect.scoped);

const main = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;

  yield* files.makeDirectory(runFolder, { recursive: true });

  if (sent === undefined) {
    return yield* run;
  }

  // A window for one folder leaves alone where the reader was, and one that takes folders does not.
  if (root !== undefined) {
    return yield* new RunError({ message: 'Use either --repo or --open.' });
  }

  const taken = yield* handOver(sent).pipe(Effect.timeoutOption('1 minute'));

  return yield* Option.isSome(taken)
    ? Effect.void
    : new RunError({ message: 'Lagotto did not take the folder. Restart it, and try again.' });
}).pipe(Effect.provide(NodeServices.layer));

// A closing terminal can send SIGHUP more than once, and `runMain` handles only SIGINT and SIGTERM.
process.on('SIGHUP', () => {
  process.kill(process.pid, 'SIGTERM');
});

NodeRuntime.runMain(main);
