import { basename, dirname, sep } from 'node:path';

import type { Repository } from '../review.ts';

/** Names a repository by the folder that people know it by, which is around a `.git` or `.bare`. */
export const nameRepository = (
  folder: string,
  home: string | undefined,
): Pick<typeof Repository.Type, 'name' | 'path'> => {
  const place = ['.git', '.bare'].includes(basename(folder)) ? dirname(folder) : folder;
  const inHome = home !== undefined && place.startsWith(home + sep);

  return {
    name: basename(place).replace(/\.git$/u, '') || place,
    path: inHome ? '~' + place.slice(home.length) : place,
  };
};
