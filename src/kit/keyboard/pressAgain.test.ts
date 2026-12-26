import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { afterEach, expect, vi } from 'vitest';

import { onMac } from './platform.ts';
import { PressAgain } from './pressAgain.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

class FakePress {
  readonly type: string;
  readonly init: KeyboardEventInit;

  constructor(type: string, init: KeyboardEventInit) {
    this.type = type;
    this.init = init;
  }
}

it.effect('presses the key on the page, together with Ctrl or ⌘', () =>
  Effect.gen(function* () {
    const pressed: unknown[] = [];
    const body = { dispatchEvent: (event: unknown) => pressed.push(event) };

    vi.stubGlobal('KeyboardEvent', FakePress);
    vi.stubGlobal('document', { body });
    yield* PressAgain.make({ key: 'p' }).effect;

    const modifier = onMac ? { metaKey: true } : { ctrlKey: true };
    const init = { key: 'p', ...modifier, bubbles: true, cancelable: true };

    expect(pressed).toEqual([{ type: 'keydown', init }]);
  }),
);
