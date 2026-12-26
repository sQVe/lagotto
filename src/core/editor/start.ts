import { isAbsolute, join } from 'node:path';

import { Effect, FileSystem, Match, Option, Stream } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { plainText } from '../plainText.ts';
import { programsOutside } from '../programs.ts';
import { ReviewError } from '../review.ts';
import { editorFault, fillCommand } from './editor.ts';

interface Opened {
  readonly command: string;
  /** The checkout under review. */
  readonly root: string;
  /** The file, from the root on. */
  readonly path: string;
  readonly line: number;
}

const nameLength = 100;
const newline = 10;

const quote = (text: string) => '“' + plainText(text, nameLength) + '”';

const countBreaks = (chunk: Uint8Array) =>
  chunk.reduce((total, byte) => total + Number(byte === newline), 0);

/** The line, or the last one of a file that is shorter now. */
const lineWithin = Effect.fn('lineWithin')(function* (file: string, line: number) {
  const files = yield* FileSystem.FileSystem;
  let breaks = 0;
  let last = newline;

  yield* files.stream(file).pipe(
    Stream.takeUntil((chunk) => {
      breaks += countBreaks(chunk);
      last = chunk.at(-1) ?? last;

      return breaks >= line;
    }),
    Stream.runDrain,
  );

  const lines = breaks + Number(last !== newline);

  return Math.max(1, Math.min(line, lines));
});

const start = Effect.fn('start')(
  function* (
    program: string,
    args: readonly string[],
    { root, path }: { root: string; path: string },
  ) {
    const child = yield* ChildProcess.make(program, args, {
      cwd: root,
      detached: true,
      // The program can start others, and those must not come from the checkout either.
      extendEnv: true,
      env: { PATH: path },
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
    });

    // The editor stays open when Lagotto closes.
    yield* Effect.asVoid(child.unref);

    // One that still runs by then has most likely started.
    return yield* Effect.timeoutOption(child.exitStatus, '1 second');
  },
  (effect) => Effect.scoped(effect),
);

/** Starts the reader's own command for a file, without a shell. */
export const startEditor: (
  opened: Opened,
) => Effect.Effect<
  void,
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> = Effect.fn('startEditor')(function* ({ command, root, path, line }: Opened) {
  const files = yield* FileSystem.FileSystem;
  const file = join(root, path);
  const fault = editorFault(command);

  if (fault !== undefined) {
    return yield* new ReviewError({ message: 'Change the editor command in Settings. ' + fault });
  }

  const kind = yield* files.stat(file).pipe(
    Effect.map(({ type }) => type),
    Effect.orElseSucceed(() => undefined),
  );

  // A link in the branch can lead to a device, which never ends.
  if (kind !== 'File' && kind !== 'Directory') {
    return yield* new ReviewError({ message: `${quote(path)} is not in the working tree.` });
  }

  // A folder, such as a submodule, has no lines.
  const known = yield* lineWithin(file, line).pipe(Effect.orElseSucceed(() => 1));
  const { program, args } = fillCommand(command, { file, line: known });

  const programs = yield* programsOutside(root);
  const found = yield* programs.find(program);

  if (found === undefined) {
    const isOwn = isAbsolute(program) && (yield* programs.isInside(program));

    const message = isOwn
      ? `${quote(program)} is in the repository, so Lagotto does not run it.`
      : `Cannot find the program ${quote(program)}. Check the editor command in Settings.`;

    return yield* new ReviewError({ message });
  }

  const failed = (how: string) =>
    new ReviewError({
      message: `${quote(program)} ${how}. Check the editor command in Settings.`,
    });

  const ended = yield* start(found, args, { root, path: programs.path }).pipe(
    Effect.mapError(() => failed('did not start')),
  );

  return yield* Option.match(ended, {
    onNone: () => Effect.void,
    onSome: Match.valueTags({
      Signaled: () => Effect.fail(failed('was stopped')),
      Exited: ({ code }) =>
        code === 0 ? Effect.void : Effect.fail(failed('stopped with code ' + code)),
    }),
  });
});
