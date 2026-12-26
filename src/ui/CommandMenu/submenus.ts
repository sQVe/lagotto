import { Schema } from 'effect';

import { commands } from '../commands.ts';

/** The lists that open inside the command menu. */
export const Submenu = Schema.Literals(['files', 'kind', 'grouping', 'layout', 'hotkeys']);

export const describeList = (
  submenu: typeof Submenu.Type | undefined,
): { readonly label: string; readonly searches: string; readonly nothing: string } => {
  const label = 'Commands';

  if (submenu === undefined) {
    return { label, searches: 'Search commands', nothing: 'No matching commands.' };
  }

  if (submenu === 'files') {
    const { name } = commands.files;

    return { label: name, searches: 'Search files', nothing: 'No matching files.' };
  }

  if (submenu === 'hotkeys') {
    return { label, searches: 'Search hotkeys', nothing: 'No matching hotkeys.' };
  }

  return { label, searches: 'Search choices', nothing: 'No matching choices.' };
};
