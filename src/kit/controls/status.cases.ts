import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { drawStatus } from './status.ts';

const example = examplesOf('Status', Schema.String);

export const examples: readonly Example[] = [
  example('urgent', 'An orange dot, with strong text.', 'Needs you', (h, says) =>
    drawStatus(h, { kind: 'urgent', says }),
  ),
  example('busy', 'A filled gray dot.', 'Working', (h, says) =>
    drawStatus(h, { kind: 'busy', says }),
  ),
  example('done', 'An empty gray ring.', 'Idle', (h, says) =>
    drawStatus(h, { kind: 'done', says }),
  ),
];
