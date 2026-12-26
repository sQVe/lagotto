import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { afterEach, expect, vi } from 'vitest';

import { watchPointing } from '../src/app/pointing.ts';
import { EnterBeside } from '../src/ui/ReviewView/browser.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A page with a file beside the diff, and whether the focus shows there by the rule in viewport.css. */
const openPage = () => {
  const dataset: Record<string, string> = {};
  let isFocusVisible = false;

  const file = {
    matches: () => false,
    closest: (place: string) => (place === '.beside' ? file : null),
    focus: (options: { focusVisible?: boolean }) => {
      isFocusVisible = options.focusVisible === true;
    },
  };

  const page = Object.assign(new EventTarget(), {
    documentElement: { dataset },
    querySelector: (place: string) => (place === '.beside .diff' ? file : null),
  });

  vi.stubGlobal('document', page);
  vi.stubGlobal('requestAnimationFrame', setImmediate);
  watchPointing();

  return {
    click: () => page.dispatchEvent(new Event('pointerdown')),
    press: (key: string) => page.dispatchEvent(Object.assign(new Event('keydown'), { key })),
    hasOutline: () => isFocusVisible && !('pointing' in dataset),
  };
};

it.effect('a file beside the diff has an outline after a key, and none after a click', () =>
  Effect.gen(function* () {
    const page = openPage();

    page.click();
    yield* EnterBeside.make({}).effect;
    expect(page.hasOutline()).toBe(false);

    page.press('o');
    yield* EnterBeside.make({}).effect;
    expect(page.hasOutline()).toBe(true);
  }),
);
