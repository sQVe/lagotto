import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { select } from './select.ts';

const example = viewExamplesOf('Select', Schema.String);

export const examples: readonly Example[] = [
  example('standard', 'enter', 'The picked choice, with an arrow.', (h, value, change) =>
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
