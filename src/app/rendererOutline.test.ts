import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { afterEach, expect, vi } from 'vitest';

import { EnterBeside } from '../ui/ReviewView/browser.ts';
import { watchPointing } from './pointing.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A page with a file beside the diff. */
const openPage = () => {
  const dataset: Record<string, string> = {};
  const focus = vi.fn<(options: FocusOptions) => void>();

  const file = {
    matches: () => false,
    closest: (place: string) => (place === '.beside' ? file : null),
    focus,
  };

  let hasSelected = false;

  const find = (place: string) => {
    const isSelection = hasSelected && place.includes('selection');

    return isSelection || place === '.beside .diff' ? file : null;
  };

  const page = Object.assign(new EventTarget(), {
    documentElement: { dataset },
    querySelector: find,
  });

  vi.stubGlobal('document', page);
  vi.stubGlobal('requestAnimationFrame', setImmediate);
  watchPointing();

  return {
    click: () => page.dispatchEvent(new Event('pointerdown')),
    press: (key: string) => page.dispatchEvent(Object.assign(new Event('keydown'), { key })),
    select: () => {
      hasSelected = true;
    },
    dataset,
    focus,
  };
};

it.effect('a file beside the diff asks for an outline, and only a key ends the pointing', () =>
  Effect.gen(function* () {
    const page = openPage();

    page.click();
    yield* EnterBeside.make({}).effect;
    expect(page.focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
    expect(page.dataset['pointing']).toBe('');

    page.press('o');
    yield* EnterBeside.make({}).effect;
    expect(page.focus).toHaveBeenCalledTimes(2);
    expect(page.focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: true });
    expect(page.dataset['pointing']).toBeUndefined();
  }),
);

it.effect('lines selected while a file opens beside the diff keep the focus', () =>
  Effect.gen(function* () {
    const page = openPage();

    vi.stubGlobal('requestAnimationFrame', (then: () => void) => {
      page.press('v');
      page.select();
      setImmediate(then);
    });

    yield* EnterBeside.make({}).effect;
    expect(page.focus).not.toHaveBeenCalled();

    // Lines that were selected before it opened are no reason to stay.
    vi.stubGlobal('requestAnimationFrame', setImmediate);
    yield* EnterBeside.make({}).effect;
    expect(page.focus).toHaveBeenCalledTimes(1);
  }),
);
