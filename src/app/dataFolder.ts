import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { Config, Effect, Option } from 'effect';

export const dataFolderIn = (platform: string, home: () => string, chosen: string): string => {
  if (isAbsolute(chosen)) {
    return join(chosen, 'lagotto');
  }

  return platform === 'darwin'
    ? join(home(), 'Library/Application Support/lagotto')
    : join(home(), '.local/share/lagotto');
};

/** Where Lagotto keeps what it saves, for every repository, worktree and host. */
export const dataFolder: Effect.Effect<string, Config.ConfigError> = Effect.gen(function* () {
  const chosen = yield* Config.option(Config.String('XDG_DATA_HOME'));

  return dataFolderIn(
    process.platform,
    homedir,
    Option.getOrElse(chosen, () => ''),
  );
});
