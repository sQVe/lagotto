import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { Option, Schema } from 'effect';

const Sent = Schema.fromJsonString(Schema.Struct({ id: Schema.String, folder: Schema.String }));

const encode = Schema.encodeSync(Sent);
const decode = Schema.decodeOption(Sent);

const fileIn = (runFolder: string) => join(runFolder, 'open.json');

const read = (file: string) => {
  try {
    return Option.getOrUndefined(decode(readFileSync(file, 'utf8')));
  } catch {
    return undefined;
  }
};

/** Leaves a folder for the window to open. A later one takes its place. */
export const sendFolder = (
  runFolder: string,
  folder: string,
): { readonly isWaiting: () => boolean; readonly takeBack: () => void } => {
  const id = randomUUID();
  const file = fileIn(runFolder);
  const pending = file + '.' + id;

  writeFileSync(pending, encode({ id, folder }));
  renameSync(pending, file);

  const isWaiting = () => read(file)?.id === id;

  const takeBack = () => {
    if (isWaiting()) {
      rmSync(file, { force: true });
    }
  };

  return { isWaiting, takeBack };
};

/** The folder that was left for the window, once. */
export const takeFolder = (runFolder: string): string | undefined => {
  const taken = fileIn(runFolder) + '.taken';

  try {
    // Reading before removing could lose a folder that comes in between.
    renameSync(fileIn(runFolder), taken);
  } catch {
    return undefined;
  }

  const sent = read(taken);

  rmSync(taken, { force: true });

  return sent?.folder;
};
