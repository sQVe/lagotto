import { Schema } from 'effect';

import { commands } from '../commands.ts';

/** The lists that open inside the command menu. */
export const Submenu = Schema.Literals([
  'files',
  'bases',
  'file',
  'queue',
  'filter',
  'view',
  'hotkeys',
]);

export const describeList = (
  submenu: typeof Submenu.Type | undefined,
  { bases, basesProblem }: { readonly bases: unknown; readonly basesProblem: string | undefined },
): { readonly label: string; readonly searches: string; readonly nothing: string } => {
  const label = 'Commands';

  if (submenu === 'files') {
    const { name } = commands.files;

    return { label: name, searches: 'Search files', nothing: 'No matching files.' };
  }

  if (submenu === 'bases') {
    const reading = basesProblem ?? 'Reading branches…';
    const noBases = bases === undefined ? reading : 'No matching branches.';

    return { label: 'Compare with', searches: 'Compare with', nothing: noBases };
  }

  if (submenu === 'hotkeys') {
    return { label, searches: 'Search hotkeys', nothing: 'No matching hotkeys.' };
  }

  return { label, searches: 'Search commands', nothing: 'No matching commands.' };
};
