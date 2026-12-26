import { afterEach, expect, test, vi } from 'vitest';

import { swapVersions } from './versions.ts';

type Draw = Parameters<typeof swapVersions>[0];

const body = Symbol('body');
const field = Symbol('field');

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Opens a review and says how often the diff took the focus. */
const openWithFocusOn = (activeElement: symbol) => {
  const focus = vi.fn<() => void>();
  const drawn = { version: 0, focus };

  vi.stubGlobal('document', { activeElement, body });
  // SAFETY: opening a review only draws it and gives it the focus.
  swapVersions((() => drawn) as unknown as Draw, { version: 0, act: 'visit', sequence: 0 });

  return focus.mock.calls.length;
};

test('a review that opens takes the focus, so that the keys scroll it', () => {
  expect(openWithFocusOn(body)).toBe(1);
});

test('a review that opens leaves the focus to what has it', () => {
  expect(openWithFocusOn(field)).toBe(0);
});
