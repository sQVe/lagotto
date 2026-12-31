import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { keyHints } from './keyHints.ts';

const example = viewExamplesOf('KeyHints', Schema.Array(Schema.String));

export const examples: readonly Example[] = [
  example('letter', ['J'], 'One key.', (h, keys) => keyHints(h, keys)),
  example('together', ['Ctrl', 'K'], 'Keys to press together, side by side.', (h, keys) =>
    keyHints(h, keys),
  ),
  example(
    'symbols',
    ['Shift', 'Enter'],
    'A symbol only for keys that most people know.',
    (h, keys) => keyHints(h, keys),
  ),
];
