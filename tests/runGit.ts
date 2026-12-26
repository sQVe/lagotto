import { Effect, Stream } from 'effect';
import { ChildProcess } from 'effect/process';

import { gitEnvironment } from '../src/core/gitEnvironment.ts';

const options = {
  ...gitEnvironment,
  env: { ...gitEnvironment.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
};

/** Runs Git as an author of its own, without the settings of this computer. */
export const runGit = Effect.fn('runGit')(function* (
  root: string,
  args: string[],
  env: Record<string, string> = {},
) {
  const author = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];

  const child = yield* ChildProcess.make('git', ['-C', root, ...author, ...args], {
    ...options,
    env: { ...options.env, ...env },
  });

  const output = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString);
  const code = yield* child.exitCode;

  if (code !== 0) {
    return yield* Effect.die(new Error('git ' + args.join(' ') + ' exited with ' + code));
  }

  return output.trim();
});
