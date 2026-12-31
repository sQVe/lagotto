import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { numberField } from './numberField.ts';

const example = viewExamplesOf('NumberField', Schema.Int);
const usual = 13;
const highest = 24;

const limits = { label: 'Text size', min: 10, max: highest } as const;

export const examples: readonly Example[] = [
  example('standard', usual, 'A number between two buttons.', (h, value, changed) =>
    numberField(h, { ...limits, id: 'example-number', value, changed }),
  ),
  example(
    'highest',
    highest,
    'The plus is pale, because it can go no higher.',
    (h, value, changed) => numberField(h, { ...limits, id: 'example-highest', value, changed }),
  ),
];
