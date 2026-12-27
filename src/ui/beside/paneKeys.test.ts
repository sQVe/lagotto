import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { press } from './paneKeys.ts';

/** An element that only knows which selector it matches. */
class FakeElement {
  readonly #selector: string;

  constructor(selector: string) {
    this.#selector = selector;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => part.trim() === this.#selector);
  }

  closest(): null {
    return null;
  }

  querySelector(): FakeElement {
    return list;
  }

  querySelectorAll(): readonly FakeElement[] {
    return rows;
  }

  focus(): void {
    page.activeElement = this;
  }
}

const list = new FakeElement('.matchList');
const rows = ['one', 'two', 'three'].map(() => new FakeElement('.matchLine'));
const page = { activeElement: list };

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLButtonElement', FakeElement);
  vi.stubGlobal('document', page);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Presses a key on the second of three rows. Says which one has the focus then, and what else it did. */
const pressInList = (key: string, shiftKey = false) => {
  const asked: string[] = [];
  const keys = { key, shiftKey, ctrlKey: false, metaKey: false, altKey: false, isComposing: false };
  const composedPath = () => [page.activeElement, list];
  const event = Object.assign(new Event('keydown'), { ...keys, composedPath });
  const area = new FakeElement('.beside');

  const stopped = vi.spyOn(event, 'stopPropagation');

  rows[1]?.focus();

  // SAFETY: a press only reads these properties, and looks for elements by selector.
  press(area as unknown as HTMLElement, event as unknown as KeyboardEvent, (pressed) => {
    asked.push(pressed);
  });

  return {
    row: rows.indexOf(page.activeElement),
    asked,
    reachesReview: stopped.mock.calls.length === 0,
  };
};

test.each([
  ['j', 2],
  ['k', 0],
])('%s goes through a list, also with Caps Lock on', (key, row) => {
  expect(pressInList(key)).toEqual({ row, asked: [], reachesReview: false });
  expect(pressInList(key.toUpperCase())).toEqual({ row, asked: [], reachesReview: false });
});

test.each([
  ['r', true],
  ['u', true],
  ['w', false],
  ['q', false],
  ['v', false],
])('whether %s in the area acts on the whole review: %s', (key, reachesReview) => {
  expect(pressInList(key)).toEqual({ row: 1, asked: [], reachesReview });
});

test.each(['J', 'K', 'R', 'C'])('Shift and %s do nothing in the area', (key) => {
  expect(pressInList(key, true)).toEqual({ row: 1, asked: [], reachesReview: false });
});
