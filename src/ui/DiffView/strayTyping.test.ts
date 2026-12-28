import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ignoreTyping } from './strayTyping.ts';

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

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('addEventListener', target.addEventListener.bind(target));
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Presses a key and tells whether anything after the first listener hears it. */
const reaches = (key: string, held: { ctrlKey?: boolean } = {}, tag = 'main') => {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key,
    ctrlKey: false,
    metaKey: false,
    ...held,
    composedPath: () => [new FakeElement(tag)],
  });

  target.dispatchEvent(event);

  return !event.defaultPrevented;
};

test.for(['v', ' ', 'Enter', 'Backspace'])('keeps “%s” from running a hotkey', (key) => {
  ignoreTyping();
  expect(reaches(key)).toBe(false);
});

test('lets hotkeys with Ctrl and keys that type nothing through', () => {
  ignoreTyping();
  expect(reaches('r', { ctrlKey: true })).toBe(true);
  expect(reaches('Escape')).toBe(true);
  expect(reaches('ArrowDown')).toBe(true);
});

test.for(['input', 'textarea', 'dialog'])('lets a key for a %s through', (tag) => {
  ignoreTyping();
  expect(reaches('v', {}, tag)).toBe(true);
});

test('goes on while the reader types, and ends after a pause', () => {
  ignoreTyping();
  vi.advanceTimersByTime(900);
  expect(reaches('a')).toBe(false);
  vi.advanceTimersByTime(900);
  expect(reaches('b')).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(reaches('c')).toBe(true);
});

test('ends after one pause when it starts twice', () => {
  ignoreTyping();
  vi.advanceTimersByTime(500);
  ignoreTyping();
  expect(reaches('a')).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(reaches('b')).toBe(true);
});

const focus = (tag: string) => {
  const focused = Object.defineProperty(new Event('focusin'), 'target', {
    value: new FakeElement(tag),
  });

  target.dispatchEvent(focused);
};

test('hotkeys work again as soon as a field has the cursor', () => {
  ignoreTyping();
  focus('input');
  expect(reaches('b')).toBe(true);
});

test('hotkeys work again as soon as the text of a comment has the cursor', () => {
  ignoreTyping();
  focus('[contenteditable]');
  expect(reaches('v')).toBe(true);
});
