import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { select } from './select.ts';

const example = examplesOf('Select', Schema.String);

export const examples: readonly Example[] = [
  example('standard', 'The picked choice, with an arrow.', 'enter', (h, value, change) =>
    select(h, {
      id: 'example-select',
      label: 'Save a comment with',
      value,
      options: [
        ['enter', 'Enter'],
        ['both', 'Ctrl+Enter'],
      ],
      picked: change,
    }),
  ),
];
