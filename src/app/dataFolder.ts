import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { Config, Effect, Option } from 'effect';

import type { Folders } from '../core/choices/file.ts';

const folderIn =
  (usual: string) =>
  (platform: string, home: () => string, chosen: string): string => {
    if (isAbsolute(chosen)) {
      return join(chosen, 'lagotto');
    }

    const folder = platform === 'darwin' ? 'Library/Application Support' : usual;

    return join(home(), folder, 'lagotto');
  };

export const dataFolderIn = folderIn('.local/share');
export const configFolderIn = folderIn('.config');

const chosenIn = (name: string) =>
  Config.option(Config.String(name)).pipe(Effect.map(Option.getOrElse(() => '')));

export const savedFolders: Effect.Effect<Folders, Config.ConfigError> = Effect.gen(function* () {
  const data = yield* chosenIn('XDG_DATA_HOME');
  const config = yield* chosenIn('XDG_CONFIG_HOME');
  const home = yield* Effect.option(Effect.try(homedir));

  return {
    data: dataFolderIn(process.platform, homedir, data),
    config: configFolderIn(process.platform, homedir, config),
    home: Option.getOrUndefined(home),
  };
});
