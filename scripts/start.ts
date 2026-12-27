import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// The entry of the whole package takes longer to read than everything else here.
import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { Console, Effect, FileSystem } from 'effect';
import { ChildProcess } from 'effect/process';

import { runElectron } from './electron.ts';
import { claim, runFolder } from './lock.ts';
import { RunError } from './runError.ts';
import { buildFolder, isBuilt } from './version.ts';

const { values } = parseArgs({ options: { repo: { type: 'string' } } });
const root = values.repo === undefined ? undefined : resolve(values.repo);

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

const main = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;

  yield* files.makeDirectory(runFolder, { recursive: true });
  // The window has the same state as in development, so only one of them can run.
  yield* claim(runFolder + '/desktop.lock');

  if (!(yield* isBuilt)) {
    yield* build;
  }

  yield* runElectron(buildFolder + '/main.mjs', { LAGOTTO_URL: undefined, LAGOTTO_REPO: root });
}).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

// A closing terminal can send SIGHUP more than once, and `runMain` handles only SIGINT and SIGTERM.
process.on('SIGHUP', () => {
  process.kill(process.pid, 'SIGTERM');
});

NodeRuntime.runMain(main);
