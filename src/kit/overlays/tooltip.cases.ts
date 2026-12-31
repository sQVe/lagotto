import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { button } from '../controls/button.ts';
import { tip } from './Tooltip.ts';

const example = viewExamplesOf('Tooltip', Schema.Null);

export const examples: readonly Example[] = [
  {
    ...example(
      'name',
      null,
      'Point at it, or press Tab to reach it. The name shows below.',
      (h, _, change) =>
        button(h, 'link', change(null)).attrs(tip('Settings')).children('Only a name'),
    ),
    opens: { hover: 'button' },
  },
  {
    ...example('detail', null, 'One line about its state below the name.', (h, _, change) =>
      button(h, 'link', change(null)).attrs(tip('View', 'Side by side')).children('With its state'),
    ),
    opens: { hover: 'button' },
  },
  {
    ...example('hotkey', null, 'The keys stand after the name.', (h, _, change) =>
      button(h, 'link', change(null))
        .attrs(tip('Search', undefined, ['Ctrl', 'F']))
        .children('With a hotkey'),
    ),
    opens: { hover: 'button' },
  },
];
