import { delimiter, dirname, isAbsolute, join, sep } from 'node:path';

import { Config, Effect, FileSystem, Match, Option, Stream } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { plainText } from '../plainText.ts';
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

type IsInside = (place: string) => Effect.Effect<boolean>;

const isWithin = (place: string, folder: string) => (place + sep).startsWith(folder + sep);

const nameLength = 100;
const executable = 0o111;
const newline = 10;

const systemFolders = ['/usr/bin', '/bin'];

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

/**
 * The folders to look for programs in, without those in the checkout and those that depend on the
 * current folder. The branch under review decides what is there.
 */
const safeFolders = Effect.fn('safeFolders')(function* (isInside: IsInside) {
  const path = yield* Config.String('PATH').pipe(Effect.orElseSucceed(() => ''));
  const folders = path.split(delimiter).filter((folder) => isAbsolute(folder));

  return yield* Effect.filter(folders, (folder) => Effect.map(isInside(folder), (own) => !own));
});

const findProgram = Effect.fn('findProgram')(function* (
  program: string,
  folders: readonly string[],
  isInside: IsInside,
) {
  const files = yield* FileSystem.FileSystem;
  const places = isAbsolute(program) ? [program] : folders.map((folder) => join(folder, program));

  const isUsable = Effect.fn('isUsable')(function* (place: string) {
    const { type, mode } = yield* files.stat(place);
    const isOwn = yield* isInside(place);

    return type === 'File' && (mode & executable) !== 0 && !isOwn;
  });

  return yield* Effect.findFirst(places, (place) =>
    isUsable(place).pipe(Effect.orElseSucceed(() => false)),
  );
});

const start = Effect.fn('start')(
  function* (
    program: string,
    args: readonly string[],
    { root, folders }: { root: string; folders: readonly string[] },
  ) {
    const child = yield* ChildProcess.make(program, args, {
      cwd: root,
      detached: true,
      // The program can start others, and those must not come from the checkout either.
      extendEnv: true,
      // An empty PATH means the current folder, which is the checkout.
      env: { PATH: (folders.length > 0 ? folders : systemFolders).join(delimiter) },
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

  const checkout = yield* files.realPath(root).pipe(Effect.orElseSucceed(() => root));

  const realPath = (place: string) => files.realPath(place).pipe(Effect.orElseSucceed(() => place));

  // A link in the checkout can lead out of it, and one outside can lead in.
  const isInside: IsInside = (place) =>
    Effect.map(Effect.all([realPath(place), realPath(dirname(place))]), (reals) =>
      [place, ...reals].some((one) => isWithin(one, root) || isWithin(one, checkout)),
    );

  const folders = yield* safeFolders(isInside);
  const found = yield* findProgram(program, folders, isInside);

  if (Option.isNone(found)) {
    const isOwn = isAbsolute(program) && (yield* isInside(program));

    const message = isOwn
      ? `${quote(program)} is in the repository, so Lagotto does not run it.`
      : `Cannot find the program ${quote(program)}. Check the editor command in Settings.`;

    return yield* new ReviewError({ message });
  }

  const failed = (how: string) =>
    new ReviewError({
      message: `${quote(program)} ${how}. Check the editor command in Settings.`,
    });

  const ended = yield* start(found.value, args, { root, folders }).pipe(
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
