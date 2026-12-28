import { Schema } from 'effect';

import { button } from '../controls/button.ts';
import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { tip } from './Tooltip.ts';

const example = examplesOf('Tooltip', Schema.Null);

export const examples: readonly Example[] = [
  example(
    'name',
    'Point at it, or press Tab to reach it. The name shows below.',
    null,
    (h, _, change) =>
      button(h, 'link', change(null)).attrs(tip('Settings')).children('Only a name'),
  ),
  example('detail', 'One line about its state below the name.', null, (h, _, change) =>
    button(h, 'link', change(null)).attrs(tip('View', 'Side by side')).children('With its state'),
  ),
  example('hotkey', 'The keys stand after the name.', null, (h, _, change) =>
    button(h, 'link', change(null))
      .attrs(tip('Search', undefined, ['Ctrl', 'F']))
      .children('With a hotkey'),
  ),
];
