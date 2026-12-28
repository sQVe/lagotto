import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Console, Effect, FileSystem, Layer, Option } from 'effect';
import { FetchHttpClient } from 'effect/http';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';

import { serveBrowser } from '../src/app/browserHost.ts';
import { savedFolders } from '../src/app/dataFolder.ts';
import { host } from '../src/app/host.ts';
import { portCount, portFor } from '../src/app/ports.ts';
import { gitEnvironment } from '../src/core/gitEnvironment.ts';
import { makeT3 } from '../src/core/t3/t3.ts';
import { compileProcesses } from './compile.ts';
import { runElectron } from './electron.ts';
import { claim, runFolder } from './lock.ts';

const { values } = parseArgs({
  options: { repo: { type: 'string' }, desktop: { type: 'boolean', default: false } },
});

const root = values.repo === undefined ? undefined : resolve(values.repo);

const desktop = Effect.fn('desktop')(function* (url: string) {
  yield* Effect.promise(() => compileProcesses(runFolder));
  yield* runElectron(runFolder + '/main.mjs', { LAGOTTO_URL: url, LAGOTTO_REPO: root });
});

const main = Effect.gen(function* () {
  const offset = yield* Config.option(Config.Int('LAGOTTO_PORT_OFFSET'));
  const files = yield* FileSystem.FileSystem;
  const processes = yield* ChildProcessSpawner.ChildProcessSpawner;

  const branch = yield* processes
    .string(ChildProcess.make('git', ['branch', '--show-current'], gitEnvironment))
    .pipe(Effect.orElseSucceed(() => ''));

  const mode = values.desktop ? 'desktop' : 'run';
  const record = runFolder + '/' + mode + '.json';

  yield* files.makeDirectory(runFolder, { recursive: true });
  yield* claim(runFolder + '/' + mode + '.lock');

  const folders = yield* savedFolders;

  const connect = values.desktop
    ? undefined
    : yield* host(root, folders, root !== undefined, undefined, yield* makeT3(folders.data));

  let attempt = 0;

  const start = Effect.suspend(() =>
    serveBrowser(connect, portFor(resolve(), Option.getOrUndefined(offset), attempt++), {
      branch: branch.trim(),
      cache: 'dev-' + mode,
    }),
  );

  const server = yield* start.pipe(
    Effect.retry({
      times: portCount - 1,
      while: (error) => error.message === 'EADDRINUSE',
    }),
  );

  const url = values.desktop ? server.url + '/?desktop' : server.url;

  yield* files.writeFileString(record, JSON.stringify({ ...server, url }) + '\n');
  yield* Effect.addFinalizer(() => files.remove(record, { force: true }).pipe(Effect.ignore));
  yield* Console.log(url);

  if (values.desktop) {
    return yield* desktop(url);
  }

  return yield* Effect.never;
}).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeServices.layer, FetchHttpClient.layer)));

// A closing terminal can send SIGHUP more than once, and `runMain` handles only SIGINT and SIGTERM.
process.on('SIGHUP', () => {
  process.kill(process.pid, 'SIGTERM');
});

NodeRuntime.runMain(main);
