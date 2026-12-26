import { delimiter, dirname, isAbsolute, join, sep } from 'node:path';

import { Config, Effect, FileSystem, Option } from 'effect';

/** Programs that the branch under review cannot have put there. */
interface Programs {
  /** The folders to look in, for the `PATH` of what is started. */
  readonly path: string;
  /** Whether a file is in the checkout, also through a link. */
  readonly isInside: (place: string) => Effect.Effect<boolean>;
  readonly find: (program: string) => Effect.Effect<string | undefined>;
}

const executable = 0o111;

const systemFolders = ['/usr/bin', '/bin'];

const isWithin = (place: string, folder: string) => (place + sep).startsWith(folder + sep);

/**
 * Finds programs, but none in the checkout and none that depend on the current folder. The branch
 * under review decides what is there.
 */
export const programsOutside: (
  root: string,
) => Effect.Effect<Programs, never, FileSystem.FileSystem> = Effect.fn('programsOutside')(
  function* (root: string) {
    const files = yield* FileSystem.FileSystem;
    const checkout = yield* files.realPath(root).pipe(Effect.orElseSucceed(() => root));

    const realPath = (place: string) =>
      files.realPath(place).pipe(Effect.orElseSucceed(() => place));

    // A link in the checkout can lead out of it, and one outside can lead in.
    const isInside = (place: string) =>
      Effect.map(Effect.all([realPath(place), realPath(dirname(place))]), (reals) =>
        [place, ...reals].some((one) => isWithin(one, root) || isWithin(one, checkout)),
      );

    const path = yield* Config.String('PATH').pipe(Effect.orElseSucceed(() => ''));
    const named = path.split(delimiter).filter((folder) => isAbsolute(folder));

    const folders = yield* Effect.filter(named, (folder) =>
      Effect.map(isInside(folder), (own) => !own),
    );

    const isUsable = Effect.fn('isUsable')(function* (place: string) {
      const { type, mode } = yield* files.stat(place);
      const isOwn = yield* isInside(place);

      return type === 'File' && (mode & executable) !== 0 && !isOwn;
    });

    const find = (program: string) => {
      const places = isAbsolute(program)
        ? [program]
        : folders.map((folder) => join(folder, program));

      const found = Effect.findFirst(places, (place) =>
        isUsable(place).pipe(Effect.orElseSucceed(() => false)),
      );

      return Effect.map(found, Option.getOrUndefined);
    };

    return {
      // An empty PATH means the current folder, which is the checkout.
      path: (folders.length > 0 ? folders : systemFolders).join(delimiter),
      isInside,
      find,
    };
  },
);
