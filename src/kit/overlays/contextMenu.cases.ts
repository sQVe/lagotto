import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { contextMenu, menuFor, OpenedMenu } from './contextMenu.ts';

const example = viewExamplesOf('ContextMenu', Schema.NullOr(OpenedMenu));

export const examples: readonly Example[] = [
  {
    ...example(
      'standard',
      null,
      'Right-click the words. Space sets the groups apart, and a hotkey stands at the end of its row.',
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
    opens: { rightClick: '.libraryTarget' },
  },
];
