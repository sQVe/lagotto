import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { contextMenu, menuFor, OpenedMenu } from './contextMenu.ts';

const example = examplesOf('ContextMenu', Schema.NullOr(OpenedMenu));

export const examples: readonly Example[] = [
  example(
    'standard',
    'Right-click the words. Space sets the groups apart, and a hotkey stands at the end of its row.',
    null,
    (h, menu, change) =>
      h.div.children(
        h.div.class('libraryTarget').attrs(menuFor('file')).children('src/app/main.ts'),
        contextMenu(h, {
          label: 'File',
          menu,
          groups: [
            {
              actions: [
                { value: 'viewed', label: 'Mark as viewed', keys: ['V'] },
                { value: 'only', label: 'Show only this file' },
              ],
            },
            {
              actions: [
                { value: 'path', label: 'Copy path' },
                { value: 'editor', label: 'Open in editor', disabled: true },
              ],
            },
          ],
          opened: change,
          closed: change(null),
          picked: () => change(null),
        }),
      ),
  ),
];
