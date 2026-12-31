import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { switchControl } from './switch.ts';

const example = viewExamplesOf('Switch', Schema.Boolean);

export const examples: readonly Example[] = [
  example('off', false, 'Gray, with the knob on the left.', (h, on, turned) =>
    switchControl(h, { id: 'example-off', label: 'Wrap long lines', on, turned }),
  ),
  example('on', true, 'Orange, with the knob on the right.', (h, on, turned) =>
    switchControl(h, { id: 'example-on', label: 'Wrap long lines', on, turned }),
  ),
];
