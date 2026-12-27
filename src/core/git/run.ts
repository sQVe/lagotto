import { Buffer, isUtf8 } from 'node:buffer';
import { resolve } from 'node:path';

import { Effect, FileSystem, Predicate, Stream } from 'effect';
import type { PlatformError } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { gitEnvironment } from '../gitEnvironment.ts';
import { ReviewError } from '../review.ts';

/** Where a repository is on the disk. */
export interface Place {
  /** The folder to run Git in, with a `.git` of its own. */
  readonly root: string;
  /** The folder that the paths of the files start from. */
  readonly top: string;
}

const cannotRun = (error: PlatformError.PlatformError) => {
  const message = Predicate.isTagged(error.reason, 'NotFound')
    ? 'Git is missing. Install Git and restart Lagotto.'
    : error.message;

  return new ReviewError({ message });
};

export const execute = Effect.fn('execute')(
  function* (root: string, args: string[], input?: string | Uint8Array, indexFile?: string) {
    const bytesIn = typeof input === 'string' ? new TextEncoder().encode(input) : input;
    const stdin = bytesIn === undefined ? 'ignore' : Stream.make(bytesIn);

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
  Effect.mapError(cannotRun),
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

/** Puts into words why Git does not open a repository. Its exit code is the same for every reason. */
const explainRefusal = (said: string) => {
  const reason = said.split(/^fatal: /mu).at(-1) ?? said;

  if (reason.startsWith('not a git repository')) {
    return 'This path is not a Git repository.';
  }

  // Git can add what to do about it in a new sentence, with the command on a line of its own.
  const line = reason
    .trim()
    .replace(/\n(?=[A-Z])/gu, '. ')
    .replace(/\s*\n\s*/gu, ' ');

  return 'Git cannot open this repository: ' + line;
};

/** Asks where something of a repository is, and says why when Git does not open it. */
const locate = Effect.fn('locate')(function* (
  folder: string,
  which: string,
): Effect.fn.Return<string, ReviewError, ChildProcessSpawner.ChildProcessSpawner> {
  const command = ChildProcess.make('git', ['-C', folder, 'rev-parse', which], {
    ...gitEnvironment,
    // In another language, the words that explainRefusal looks for would not match.
    env: { ...gitEnvironment.env, LC_ALL: 'C' },
    stdin: 'ignore',
  });

  const { code, output, said } = yield* Effect.gen(function* () {
    const { stdout, stderr, exitCode } = yield* command;

    return yield* Effect.all(
      {
        output: Stream.mkString(Stream.decodeText(stdout)),
        said: Stream.mkString(Stream.decodeText(stderr)),
        code: exitCode,
      },
      { concurrency: 'unbounded' },
    );
  }).pipe(Effect.scoped, Effect.mapError(cannotRun));

  if (code !== 0) {
    return yield* new ReviewError({ message: explainRefusal(said) });
  }

  return output.slice(0, -1);
});

/** Finds the top folder of the files of the repository that a folder is in. */
export const findTop = (folder: string): ReturnType<typeof locate> =>
  locate(folder, '--show-toplevel');

/** Finds the folder that Git uses from here, if any. */
const findGitFolder = (folder: string) =>
  locate(folder, '--absolute-git-dir').pipe(Effect.orElseSucceed(() => undefined));

/**
 * Finds the repository that a folder is in. With `core.worktree`, its files can be in a folder
 * without its `.git`. Then Git runs in a folder in `scratch` that points to the repository.
 */
export const findPlace = Effect.fn('findPlace')(function* (folder: string, scratch: string) {
  const fs = yield* FileSystem.FileSystem;

  const [top, gitFolder] = yield* Effect.all(
    [findTop(folder), locate(folder, '--absolute-git-dir')],
    { concurrency: 'unbounded' },
  );

  const found = top === folder ? gitFolder : yield* findGitFolder(top);

  if (found === gitFolder && (yield* fs.exists(top + '/.git'))) {
    return { root: top, top } satisfies Place;
  }

  const root = resolve(scratch, 'repository');

  yield* fs.makeDirectory(root, { recursive: true });
  yield* fs.writeFileString(root + '/.git', 'gitdir: ' + gitFolder + '\n');

  // Among the files, Git would only look at those in this folder.
  if ((yield* locate(root, '--show-prefix')) !== '') {
    return yield* new ReviewError({
      message:
        'The files of this repository are in ' +
        top +
        ', and so is the temporary folder. Set TMPDIR to a folder outside it and restart Lagotto.',
    });
  }

  return { root, top } satisfies Place;
});
