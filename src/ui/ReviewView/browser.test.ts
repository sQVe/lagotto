import { it } from '@effect/vitest';
import { Effect, Fiber, Stream } from 'effect';
import { afterEach, expect, vi } from 'vitest';

import { menuFor } from '../../kit/overlays/contextMenu.ts';
import { diffEnters, ReadPointed } from './browser.ts';
import { ReviewMessage } from './definition.ts';

class FakeElement {
  readonly dataset: Readonly<Record<string, string | undefined>>;

  constructor(attributes: ReturnType<typeof menuFor>) {
    this.dataset = {
      menu: attributes['data-menu'],
      menuIndex: attributes['data-menu-index'],
    };
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect.each([
  { place: 'the file list', focused: menuFor('file', 1), opened: { index: 1 } },
  { place: 'the matches of a search', focused: menuFor('foundFile', 1), opened: { index: 1 } },
  { place: 'the diff', focused: menuFor('selection', 1), opened: {} },
])('reads which file has the focus in $place', ({ focused, opened }) =>
  Effect.gen(function* () {
    vi.stubGlobal('HTMLElement', FakeElement);
    vi.stubGlobal('document', { activeElement: new FakeElement(focused) });

    expect(yield* ReadPointed.make({}).effect).toEqual(ReviewMessage.OpenedBeside(opened));
  }),
);

it.effect('Enter steps from the diff itself, once for each press', () =>
  Effect.gen(function* () {
    const diff = {};

    const page = Object.assign(new EventTarget(), {
      activeElement: diff,
      querySelector: () => diff,
    });

    const press = (init: Partial<KeyboardEventInit>) => {
      const plain = {
        key: 'Enter',
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
      };

      const event = new Event('keydown', { cancelable: true });

      page.dispatchEvent(Object.assign(event, plain, { repeat: false, isComposing: false }, init));

      return event.defaultPrevented;
    };

    vi.stubGlobal('document', page);

    const steps = yield* Effect.forkChild(Stream.runCollect(Stream.take(diffEnters, 2)));

    yield* Effect.yieldNow;
    expect(press({ repeat: true })).toBe(false);
    expect(press({ ctrlKey: true })).toBe(false);
    expect(press({ key: 'j' })).toBe(false);

    page.activeElement = { name: 'a button in the diff' };
    expect(press({})).toBe(false);

    page.activeElement = diff;
    expect(press({})).toBe(true);
    expect(press({ shiftKey: true })).toBe(true);

    expect(yield* Fiber.join(steps)).toEqual([
      ReviewMessage.SteppedMatch({ back: false }),
      ReviewMessage.SteppedMatch({ back: true }),
    ]);
  }),
);
