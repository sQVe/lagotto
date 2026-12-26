import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ignoreHeldEnter } from './heldEnter.ts';

const page = new EventTarget();

beforeEach(() => {
  // The page root hears a key before a listener on the window that does not capture.
  vi.stubGlobal(
    'addEventListener',
    (name: string, listener: () => void, options: AddEventListenerOptions) => {
      if (options.capture === true) {
        page.addEventListener(name, listener, options);
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Holds a key down for three repeats. Counts how often a list on the page hears it, and how often the
 * browser does what the key does in a field.
 */
const hold = (key: string) => {
  const list = new AbortController();
  const hear = vi.fn<() => void>();

  page.addEventListener('keydown', hear, { signal: list.signal });

  const typed = [false, true, true, true].filter((repeat) =>
    page.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, repeat })),
  );

  list.abort();

  return { heard: hear.mock.calls.length, typed: typed.length };
};

test('each press of Enter counts once, however long it is held', () => {
  const guard = new AbortController();

  ignoreHeldEnter(guard.signal);
  expect(hold('Enter')).toEqual({ heard: 1, typed: 1 });
  expect(hold('Enter')).toEqual({ heard: 1, typed: 1 });
  guard.abort();
  expect(hold('Enter')).toEqual({ heard: 4, typed: 4 });
});

test.for(['ArrowDown', 'ArrowUp', 'Backspace', 'a'])('a held %s goes on', (key) => {
  const guard = new AbortController();

  ignoreHeldEnter(guard.signal);
  expect(hold(key)).toEqual({ heard: 4, typed: 4 });
  guard.abort();
});
