import { dirname, resolve } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schedule } from 'effect';
import { ChildProcess } from 'effect/process';

import { runGit } from '../tests/runGit.ts';

// Lets Vitest's `--changed` see files this test starts without importing them.
import.meta.glob(['./start.ts', './build.ts']);

const appThatSays = (word: string) =>
  "import { appendFileSync } from 'node:fs';\n\nappendFileSync('ran', '" + word + "');\n";

/** Takes folders as the window does, but later than two clicks come, until a test ends it. */
const appThatTakes = [
  "import { appendFileSync, existsSync } from 'node:fs';",
  "import { takeFolder } from '" + resolve('src/app/desktop/sentFolder.ts') + "';",
  `
appendFileSync('ran', 'started;');

const take = () => {
  const folder = takeFolder('.lagotto-dev');

  if (folder !== undefined) {
    appendFileSync('ran', folder + ';');
  }

  if (existsSync('.lagotto-dev/end')) {
    process.exit(0);
  }
};

setTimeout(() => setInterval(take, 20), 500);
// It ends by itself if a test forgets it.
setTimeout(() => process.exit(1), 30_000);
`,
].join('\n');

/** A small app in a repository, with Node in place of Electron. */
const makeApp = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.makeTempDirectoryScoped();

  const write = (name: string, text: string) => files.writeFileString(folder + '/' + name, text);

  const commit = runGit(folder, ['add', '.']).pipe(
    Effect.andThen(runGit(folder, ['commit', '-qm', 'Change'])),
  );

  yield* files.makeDirectory(folder + '/src/app', { recursive: true });
  yield* write('.gitignore', 'dist/\n.lagotto-dev/\nran\nelectron\n');
  yield* write('index.html', '<!doctype html>\n<title>App</title>\n');
  yield* write('src/app/main.ts', appThatSays('A'));
  yield* write('src/app/hostProcess.ts', 'export {};\n');
  yield* write('src/app/preload.ts', 'export {};\n');
  yield* files.symlink(process.execPath, folder + '/electron');
  yield* runGit(folder, ['init', '-qb', 'main']);
  // It adds a line to what Git says about a folder without edits.
  yield* runGit(folder, ['config', 'status.branch', 'true']);
  yield* commit;

  const tools = [folder, dirname(process.execPath), process.env.PATH ?? ''];

  const run = Effect.fnUntraced(
    function* (script: string, args: readonly string[] = []) {
      const runner = yield* ChildProcess.make(
        process.execPath,
        [resolve('scripts', script), ...args],
        {
          cwd: folder,
          extendEnv: true,
          env: { PATH: tools.join(':') },
          stdout: 'ignore',
          stderr: 'ignore',
          forceKillAfter: '1 second',
        },
      );

      return Number(yield* runner.exitCode);
    },
    Effect.scoped,
    Effect.timeout('20 seconds'),
  );

  const start = run('start.ts');

  const ran = files.readFileString(folder + '/ran');

  return { files, folder, write, commit, run, start, ran };
});

it.live(
  'builds the app once for each version',
  () =>
    Effect.gen(function* () {
      const { files, folder, write, commit, start, ran } = yield* makeApp;
      const kept = folder + '/dist/kept';

      expect(yield* start).toBe(0);
      expect(yield* files.exists(folder + '/dist/page/index.html')).toBe(true);

      yield* files.writeFileString(kept, '');
      expect(yield* start).toBe(0);
      expect(yield* files.exists(kept)).toBe(true);

      yield* write('src/app/main.ts', appThatSays('B'));
      expect(yield* start).toBe(0);
      yield* write('src/app/main.ts', appThatSays('C'));
      yield* commit;
      expect(yield* start).toBe(0);
      expect(yield* ran).toBe('AABC');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);

it.live(
  'takes no earlier build when Git cannot say what changed',
  () =>
    Effect.gen(function* () {
      const { write, start, ran } = yield* makeApp;

      expect(yield* start).toBe(0);
      yield* write('src/app/main.ts', appThatSays('B'));
      yield* write('.git/index', 'broken');
      expect(yield* start).toBe(0);
      expect(yield* ran).toBe('AB');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);

it.live(
  'leaves the build alone that an open window runs from',
  () =>
    Effect.gen(function* () {
      const { files, folder, write, run, start } = yield* makeApp;
      const lock = folder + '/.lagotto-dev/desktop.lock';

      expect(yield* start).toBe(0);
      yield* write('.lagotto-dev/desktop.lock', JSON.stringify({ pid: process.pid }));

      expect(yield* run('build.ts')).not.toBe(0);
      expect(yield* files.exists(folder + '/dist/main.mjs')).toBe(true);

      yield* files.remove(lock);
      expect(yield* run('build.ts')).toBe(0);
      expect(yield* files.exists(lock)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);

it.live(
  'starts no earlier version when the build fails',
  () =>
    Effect.gen(function* () {
      const { write, commit, start, ran } = yield* makeApp;

      expect(yield* start).toBe(0);
      yield* write('src/app/preload.ts', 'const broken = ;\n');
      yield* commit;

      expect(yield* start).not.toBe(0);
      expect(yield* start).not.toBe(0);
      expect(yield* ran).toBe('A');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);

/** Ends the app that a test left running. */
const endApp = Effect.fn('endApp')(function* ({
  files,
  folder,
  write,
}: Effect.Success<typeof makeApp>) {
  yield* write('.lagotto-dev/end', '');

  yield* files
    .exists(folder + '/.lagotto-dev/desktop.lock')
    .pipe(
      Effect.repeat({ while: (held) => held, schedule: Schedule.spaced('50 millis') }),
      Effect.timeout('20 seconds'),
    );
}, Effect.orDie);

it.live(
  'starts one window for folders that come at once, and leaves it open',
  () =>
    Effect.gen(function* () {
      const app = yield* makeApp;
      const { files, folder, write, run, ran } = app;
      const words = Effect.map(ran, (text) => text.split(';').slice(0, -1));

      yield* write('src/app/main.ts', appThatTakes);
      yield* Effect.addFinalizer(() => endApp(app));

      const opened = yield* Effect.forEach(
        ['/work/shop', '/work/notes'],
        (place) => run('start.ts', ['--open', place]),
        { concurrency: 'unbounded' },
      );

      expect(opened).toEqual([0, 0]);
      expect(yield* files.exists(folder + '/.lagotto-dev/desktop.lock')).toBe(true);
      expect(yield* words).toHaveLength(2);

      expect(yield* run('start.ts', ['--open', '/work/last'])).toBe(0);
      expect((yield* words).toSpliced(1, 1)).toEqual(['started', '/work/last']);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);

it.live(
  'says when Lagotto does not start for a folder, and does not keep the folder',
  () =>
    Effect.gen(function* () {
      const { files, folder, write, run } = yield* makeApp;

      yield* write('src/app/main.ts', 'const broken = ;\n');

      expect(yield* run('start.ts', ['--open', '/work/shop'])).not.toBe(0);
      expect(yield* files.exists(folder + '/.lagotto-dev/open.json')).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  60_000,
);
