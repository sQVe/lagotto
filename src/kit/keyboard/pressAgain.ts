import { Effect, Schema } from 'effect';
import { Command } from 'effect/ui';

import { onMac } from './platform.ts';

/** Presses a key with Ctrl, or with ⌘ on macOS, for a listener that an open menu kept it from. */
export const PressAgain = Command.make('PressAgain', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sync(() => {
    const modifier = onMac ? { metaKey: true } : { ctrlKey: true };
    const press = { key, ...modifier, bubbles: true, cancelable: true };

    document.body.dispatchEvent(new KeyboardEvent('keydown', press));
  }),
);
