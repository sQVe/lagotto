import { Buffer, isUtf8 } from 'node:buffer';

import { Effect, Predicate, Stream } from 'effect';
import { ChildProcess } from 'effect/process';

import { gitEnvironment } from '../gitEnvironment.ts';
import { ReviewError } from '../review.ts';

export const execute = Effect.fn('execute')(
  function* (root: string, args: string[], input?: string, indexFile?: string) {
    const stdin = input === undefined ? 'ignore' : Stream.encodeText(Stream.make(input));

    const child = yield* ChildProcess.make('git', ['-C', root, '-c', 'color.ui=false', ...args], {
      ...gitEnvironment,
      env: { ...gitEnvironment.env, GIT_INDEX_FILE: indexFile },
      stdin,
      stderr: 'ignore',
    });

    const chunks = yield* Stream.runCollect(child.stdout);
    const bytes = Buffer.concat(chunks);
    const output = bytes.toString('utf8');
    const code = yield* child.exitCode;

    return { code, output, bytes, valid: isUtf8(bytes) };
  },
  Effect.scoped,
  Effect.mapError((error) => {
    const message = Predicate.isTagged(error.reason, 'NotFound')
      ? 'Git is missing. Install Git and restart Lagotto.'
      : error.message;

    return new ReviewError({ message });
  }),
);

export const git = Effect.fn('git')(function* (
  root: string,
  args: string[],
  message?: string,
  indexFile?: string,
) {
  const result = yield* execute(root, args, undefined, indexFile);

  if (result.code !== 0) {
    return yield* new ReviewError({ message: message ?? 'Git could not read the changes.' });
  }

  return result.output;
});
