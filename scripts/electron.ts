import { Effect } from 'effect';
import type { PlatformError, Scope } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { RunError } from './runError.ts';

// Electron ends at once on a second signal. Its launcher passes one on, so signal only the launcher.
const quit = (app: ChildProcessSpawner.ChildProcessHandle) =>
  Effect.sync(() => process.kill(app.pid, 'SIGTERM')).pipe(
    Effect.andThen(app.exitCode),
    Effect.timeout('10 seconds'),
    Effect.ignoreCause,
  );

/** Runs the app until its window closes. */
export const runElectron = Effect.fn('runElectron')(function* (
  entry: string,
  env: Record<string, string | undefined>,
): Effect.fn.Return<
  void,
  RunError | PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner | Scope.Scope
> {
  const child = yield* ChildProcess.make('electron', [entry], {
    extendEnv: true,
    env: { ELECTRON_RUN_AS_NODE: undefined, ...env },
    stdout: 'inherit',
    stderr: 'inherit',
    forceKillAfter: '1 second',
  });

  const code = yield* child.exitCode.pipe(Effect.onInterrupt(() => quit(child)));

  return yield* code === 0
    ? Effect.void
    : new RunError({ message: 'Electron exited with code ' + code });
});
