import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { keyHints } from './keyHints.ts';

const example = examplesOf('KeyHints', Schema.Array(Schema.String));

export const examples: readonly Example[] = [
  example('letter', 'One key.', ['J'], (h, keys) => keyHints(h, keys)),
  example('together', 'Keys to press together, side by side.', ['Ctrl', 'K'], (h, keys) =>
    keyHints(h, keys),
  ),
  example(
    'symbols',
    'A symbol only for keys that most people know.',
    ['Shift', 'Enter'],
    (h, keys) => keyHints(h, keys),
  ),
];
