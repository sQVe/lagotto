import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Console, Effect, FileSystem, Option, Predicate, Schema } from 'effect';
import type { PlatformError } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { build } from 'vite-plus';

import { DevError, serveBrowser } from '../src/app/browserHost.ts';
import { savedFolders } from '../src/app/dataFolder.ts';
import { host } from '../src/app/host.ts';
import { portCount, portFor } from '../src/app/ports.ts';
import { gitEnvironment } from '../src/core/gitEnvironment.ts';

const { values } = parseArgs({
  options: { repo: { type: 'string' }, desktop: { type: 'boolean', default: false } },
});

/** A run for one folder is for a check, and must not change where the reader left Lagotto. */
const isTrial = values.repo !== undefined;
const root = resolve(values.repo ?? '.');

const compile = async (entry: string, format: 'es' | 'cjs', fileName: string) => {
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      ssr: 'src/app/' + entry + '.ts',
      outDir: '.lagotto-dev',
      emptyOutDir: false,
      copyPublicDir: false,
      rolldownOptions: { external: ['electron'], output: { format, entryFileNames: fileName } },
    },
  });
};

// `process.kill` reads 0 and negative pids as process groups.
const Pid = Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)));
const Record = Schema.fromJsonString(Schema.Struct({ pid: Pid }));
const decodeRecord = Schema.decodeOption(Record);

const owner = (text: string) => {
  const record = decodeRecord(text);

  return Option.map(record, (decoded) => decoded.pid);
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return Predicate.hasProperty(error, 'code') && error.code === 'EPERM';
  }
};

const missing = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'NotFound');

const exists = (error: PlatformError.PlatformError) =>
  Predicate.isTagged(error.reason, 'AlreadyExists');

const takeOver = Effect.fn('takeOver')(function* (
  lock: string,
  create: Effect.Effect<void, PlatformError.PlatformError>,
) {
  const files = yield* FileSystem.FileSystem;

  const text = yield* files
    .readFileString(lock)
    .pipe(Effect.catchIf(missing, () => Effect.succeed('')));

  const pid = owner(text);

  if (Option.isSome(pid) && alive(pid.value)) {
    return yield* new DevError({
      message:
        'Another runner (pid ' +
        String(pid.value) +
        ') holds ' +
        lock +
        '. Stop it, or delete the file if no runner is active.',
    });
  }

  yield* files.remove(lock, { force: true });

  return yield* create.pipe(
    Effect.catchIf(exists, () =>
      Effect.fail(new DevError({ message: 'Another runner took ' + lock + '.' })),
    ),
  );
});

// Linking a complete file claims the lock atomically, so no runner reads a half-written lock.
const claim = Effect.fn('claim')(function* (lock: string) {
  const files = yield* FileSystem.FileSystem;
  const pending = yield* files.makeTempFileScoped({ directory: '.lagotto-dev' });

  yield* files.writeFileString(pending, JSON.stringify({ pid: process.pid }) + '\n');

  const create = files.link(pending, lock);

  yield* create.pipe(Effect.catchIf(exists, () => takeOver(lock, create)));

  yield* Effect.addFinalizer(() =>
    files.readFileString(lock).pipe(
      Effect.flatMap((text) =>
        Option.contains(owner(text), process.pid)
          ? files.remove(lock, { force: true })
          : Effect.void,
      ),
      Effect.ignore,
    ),
  );
});

// Electron ends at once on a second signal. Its launcher passes one on, so signal only the launcher.
const quit = (app: ChildProcessSpawner.ChildProcessHandle) =>
  Effect.sync(() => process.kill(app.pid, 'SIGTERM')).pipe(
    Effect.andThen(app.exitCode),
    Effect.timeout('10 seconds'),
    Effect.ignoreCause,
  );

const desktop = Effect.fn('desktop')(function* (url: string) {
  yield* Effect.promise(() => compile('main', 'es', 'main.mjs'));
  yield* Effect.promise(() => compile('preload', 'cjs', 'preload.cjs'));

  const child = yield* ChildProcess.make('electron', ['.lagotto-dev/main.mjs'], {
    extendEnv: true,
    env: {
      ELECTRON_RUN_AS_NODE: undefined,
      LAGOTTO_URL: url,
      LAGOTTO_REPO: root,
      LAGOTTO_TRIAL: String(isTrial),
    },
    stdout: 'inherit',
    stderr: 'inherit',
    forceKillAfter: '1 second',
  });

  const code = yield* child.exitCode.pipe(Effect.onInterrupt(() => quit(child)));

  return yield* code === 0
    ? Effect.void
    : new DevError({ message: 'Electron exited with code ' + code });
});

const main = Effect.gen(function* () {
  const offset = yield* Config.option(Config.Int('LAGOTTO_PORT_OFFSET'));
  const files = yield* FileSystem.FileSystem;
  const processes = yield* ChildProcessSpawner.ChildProcessSpawner;

  const branch = yield* processes
    .string(ChildProcess.make('git', ['branch', '--show-current'], gitEnvironment))
    .pipe(Effect.orElseSucceed(() => ''));

  const mode = values.desktop ? 'desktop' : 'run';
  const record = '.lagotto-dev/' + mode + '.json';

  yield* files.makeDirectory('.lagotto-dev', { recursive: true });
  yield* claim('.lagotto-dev/' + mode + '.lock');

  const connect = values.desktop ? undefined : yield* host(root, yield* savedFolders, isTrial);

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
}).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

// A closing terminal can send SIGHUP more than once, and `runMain` handles only SIGINT and SIGTERM.
process.on('SIGHUP', () => {
  process.kill(process.pid, 'SIGTERM');
});

NodeRuntime.runMain(main);
