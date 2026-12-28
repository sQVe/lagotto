import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { silenceLetters } from './letterKeys.ts';

/** An element that only knows which selectors it matches. */
class FakeElement {
  readonly #tag: string;

  constructor(tag: string) {
    this.#tag = tag;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => part.trim().startsWith(this.#tag));
  }
}

const target = new EventTarget();

/** Hears what the page below handles first, so nothing listens here in time to stop a key. */
const tooLate = new EventTarget();
const root = { dataset: {} as Record<string, string> };
const plain = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };

let turnOn = new AbortController();

beforeEach(() => {
  turnOn = new AbortController();
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', { documentElement: root });

  vi.stubGlobal(
    'addEventListener',
    (type: string, listener: EventListener, options: AddEventListenerOptions) => {
      const phase = options.capture === true ? target : tooLate;

      phase.addEventListener(type, listener, options);
    },
  );

  silenceLetters(turnOn.signal);
});

afterEach(() => {
  turnOn.abort();
  vi.unstubAllGlobals();
});

/** Presses a key and tells whether anything after the first listener hears it. */
const reaches = (key: string, held: Partial<typeof plain> = {}, tag = 'main') => {
  const hear = vi.fn<() => void>();

  const event = Object.assign(new Event('keydown'), {
    key,
    ...plain,
    ...held,
    composedPath: () => [new FakeElement(tag)],
  });

  target.addEventListener('keydown', hear, { once: true });
  target.dispatchEvent(event);
  target.removeEventListener('keydown', hear);

  return hear.mock.calls.length > 0;
};

test('letters and signs reach nothing, also with Shift', () => {
  expect(['j', 'å', '/', '?'].filter((key) => reaches(key))).toEqual([]);
  expect(reaches('J', { shiftKey: true })).toBe(false);
  expect(reaches('/', { shiftKey: true })).toBe(false);
});

test('keys with Ctrl or ⌘ and those that type no letter still work', () => {
  const others = [' ', 'Enter', 'Escape', 'Backspace', 'ArrowDown', 'Tab', 'Shift'];

  expect(others.filter((key) => !reaches(key))).toEqual([]);
  expect(reaches('d', { ctrlKey: true })).toBe(true);
  expect(reaches('k', { metaKey: true })).toBe(true);
});

test('letters are typed in a field', () => {
  expect(reaches('j', {}, 'input')).toBe(true);
  expect(reaches('/', {}, 'textarea')).toBe(true);
});

test('letters work again once they are turned on', () => {
  expect(root.dataset).toEqual({ letters: 'off' });
  turnOn.abort();
  expect(root.dataset).toEqual({});
  expect(reaches('j')).toBe(true);
});
