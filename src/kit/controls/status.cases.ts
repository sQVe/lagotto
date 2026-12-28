import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';

import { drawStatus } from './status.ts';

const example = viewExamplesOf('Status', Schema.String);

export const examples: readonly Example[] = [
  example('urgent', 'Needs you', 'An orange dot, with strong text.', (h, says) =>
    drawStatus(h, { kind: 'urgent', says }),
  ),
  example('busy', 'Working', 'A filled gray dot.', (h, says) =>
    drawStatus(h, { kind: 'busy', says }),
  ),
  example('done', 'Idle', 'An empty gray ring.', (h, says) =>
    drawStatus(h, { kind: 'done', says }),
  ),
];
