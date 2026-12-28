import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { numberField } from './numberField.ts';

const example = examplesOf('NumberField', Schema.Int);
const usual = 13;
const highest = 24;

const limits = { label: 'Text size', min: 10, max: highest } as const;

export const examples: readonly Example[] = [
  example('standard', 'A number between two buttons.', usual, (h, value, changed) =>
    numberField(h, { ...limits, id: 'example-number', value, changed }),
  ),
  example(
    'highest',
    'The plus is pale, because it can go no higher.',
    highest,
    (h, value, changed) => numberField(h, { ...limits, id: 'example-highest', value, changed }),
  ),
];
