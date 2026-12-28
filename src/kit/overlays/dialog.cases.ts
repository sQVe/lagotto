import { Schema } from 'effect';

import { button } from '../controls/button.ts';
import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { dialog, dialogFooter } from './dialog.ts';

const example = examplesOf('Dialog', Schema.Boolean);

export const examples: readonly Example[] = [
  example(
    'standard',
    'Press the button. The page behind is blurred. Escape or a click outside closes the dialog.',
    false,
    (h, open, change) =>
      h.div.children(
        button(h, 'main', change(true)).children('Open the dialog'),
        dialog(h, { label: 'Example', open, closed: change(false) })
          .class('libraryDialog')
          .children(
            h.p.class('libraryDialogText').children('What the dialog is about.'),
            dialogFooter(h, []),
          ),
      ),
  ),
];
