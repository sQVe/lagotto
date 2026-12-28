import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { switchControl } from './switch.ts';

const example = examplesOf('Switch', Schema.Boolean);

export const examples: readonly Example[] = [
  example('off', 'Gray, with the knob on the left.', false, (h, on, turned) =>
    switchControl(h, { id: 'example-off', label: 'Wrap long lines', on, turned }),
  ),
  example('on', 'Orange, with the knob on the right.', true, (h, on, turned) =>
    switchControl(h, { id: 'example-on', label: 'Wrap long lines', on, turned }),
  ),
  example('disabled', 'Faded, and does nothing when pressed.', false, (h, on, turned) =>
    switchControl(h, { id: 'example-disabled', label: 'Follow T3', on, turned, disabled: true }),
  ),
];
