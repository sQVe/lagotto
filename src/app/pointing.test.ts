import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { watchPointing } from './pointing.ts';

/** An element that only knows which selector it matches. */
class FakeElement {
  readonly #selector: string;

  constructor(selector: string) {
    this.#selector = selector;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => part.trim() === this.#selector);
  }
}

const dataset: Record<string, string> = {};

beforeEach(() => {
  const page = Object.assign(new EventTarget(), { documentElement: { dataset } });

  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', page);
  watchPointing();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Clicks and then presses a key in an element. Tells whether the outline may show again. */
const showsFocus = (key: string, selector: string) => {
  const composedPath = () => [new FakeElement(selector)];

  document.dispatchEvent(new Event('pointerdown'));
  document.dispatchEvent(Object.assign(new Event('keydown'), { key, composedPath }));

  return !('pointing' in dataset);
};

test.for(['ArrowDown', 'End', 'j', 'k', 'J', 'K'])(
  'after a click, %s in a list shows which row has the focus',
  (key) => {
    expect(showsFocus(key, '.matchList')).toBe(true);
    expect(showsFocus(key, '.besideList')).toBe(true);
    expect(showsFocus(key, '[role="treeitem"]')).toBe(true);
  },
);

test.for(['j', 'J', 'End'])('after a click, %s in the diff frames nothing', (key) => {
  expect(showsFocus(key, '.diff')).toBe(false);
});
