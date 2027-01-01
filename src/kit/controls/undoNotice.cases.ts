import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { undoNotice } from './undoNotice.ts';

const draw = viewExamplesOf('UndoNotice', Schema.Boolean);

const example = (state: string, said: string, shows: string): Example =>
  draw(state, true, shows, (h, isShown, change) => {
    const close = change(false);
    const notice = isShown ? undoNotice(h, said, { undo: close, close }) : null;

    return h.div.children(notice);
  });

export const examples: readonly Example[] = [
  example(
    'standard',
    'Comment deleted.',
    'A calm box with a thin edge. Each button takes the notice away.',
  ),
  {
    ...example(
      'long',
      'Removed customer-notification-preferences-service. Its folder and comments are untouched.',
      'The words wrap, and a long name breaks. Undo and Close stay whole beside them.',
    ),
    width: 'narrow',
    widths: [280, 420],
  },
];
