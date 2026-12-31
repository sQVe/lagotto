import { Effect } from 'effect';
import { BrowserHost } from 'effect/ui/html';

import { watchPointing } from '../../src/app/pointing.ts';
import { Tooltip } from '../../src/kit/overlays/Tooltip.ts';

const place = document.createElement('div');

document.body.append(place);
watchPointing();

const tooltip = BrowserHost.mountEffect(Tooltip, {}, place, { head: false }).pipe(
  Effect.andThen(Effect.never),
  Effect.scoped,
  Effect.tapCause(Effect.logError),
);

Effect.runFork(tooltip);
