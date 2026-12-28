import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { scrollKeys } from '../../kit/keyboard/scrollKeys.ts';
import { press } from './paneKeys.ts';

/** An element that only knows which selector it matches. */
class FakeElement {
  readonly #selector: string;

  readonly #top: number;
  readonly clientHeight = 200;

  constructor(selector: string, top = 0) {
    this.#selector = selector;
    this.#top = top;
  }

  getBoundingClientRect(): { readonly top: number } {
    return { top: this.#top };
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
const rows = [0, 100, 200].map((top) => new FakeElement('.matchLine', top));
const page = { activeElement: list };

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLButtonElement', FakeElement);
  vi.stubGlobal('document', page);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const plain = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

type Held = typeof plain;

/**
 * Presses a key on the second of three rows, or in code beside the diff. Says which row has the
 * focus then, and what else it did.
 */
const pressInList = (
  key: string,
  held: Partial<Held> = {},
  readScroll = scrollKeys(),
  isTaken = false,
  isInCode = false,
) => {
  const asked: string[] = [];
  const keys = { key, ...plain, ...held, isComposing: false };
  const code = new FakeElement('.diff');
  const composedPath = () => (isInCode ? [code] : [page.activeElement, list]);

  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    ...keys,
    composedPath,
  });

  const area = new FakeElement('.beside');

  if (isTaken) {
    event.preventDefault();
  }

  const stopped = vi.spyOn(event, 'stopPropagation');

  rows[1]?.focus();

  // SAFETY: a press only reads these properties, and looks for elements by selector.
  press(
    area as unknown as HTMLElement,
    event as unknown as KeyboardEvent,
    (pressed) => {
      asked.push(pressed);
    },
    readScroll,
  );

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
  ['n', true],
  ['z', true],
  ['w', false],
  ['q', false],
  ['v', false],
])('whether %s in the area acts on the whole review: %s', (key, reachesReview) => {
  expect(pressInList(key)).toEqual({ row: 1, asked: [], reachesReview });
});

test('Z in code beside the diff does not center the diff', () => {
  expect(pressInList('z', {}, scrollKeys(), false, true)).toMatchObject({ reachesReview: false });
});

test.each(['J', 'K', 'R', 'C'])('Shift and %s do nothing in the area', (key) => {
  expect(pressInList(key, { shiftKey: true })).toEqual({ row: 1, asked: [], reachesReview: false });
});

test('Shift+N goes back through the list from the area too', () => {
  expect(pressInList('N', { shiftKey: true })).toEqual({ row: 1, asked: [], reachesReview: true });
});

test('Y copies in the area, and Shift+Y copies the comments of the whole review', () => {
  expect(pressInList('y')).toEqual({ row: 1, asked: ['copied'], reachesReview: false });

  expect(pressInList('Y', { shiftKey: true })).toEqual({
    row: 1,
    asked: [],
    reachesReview: true,
  });
});

test.each([
  ['d', { ctrlKey: true }, 2],
  ['u', { ctrlKey: true }, 0],
  ['G', { shiftKey: true }, 2],
])('%s with %o goes through a list', (key, held, row) => {
  expect(pressInList(key, held)).toEqual({ row, asked: [], reachesReview: false });
});

test.each([false, true])('/ in a list starts a search, with Shift %s', (shiftKey) => {
  expect(pressInList('/', { shiftKey })).toEqual({ row: 1, asked: [], reachesReview: true });
});

test('G has to be pressed twice in a list', () => {
  const readScroll = scrollKeys();

  expect(pressInList('g', {}, readScroll)).toMatchObject({ row: 1, reachesReview: false });
  expect(pressInList('g', {}, readScroll)).toMatchObject({ row: 0, reachesReview: false });
});

test('a key that the list of matches took comes between two presses of G', () => {
  const readScroll = scrollKeys();

  pressInList('g', {}, readScroll);
  pressInList('ArrowDown', {}, readScroll, true);
  expect(pressInList('g', {}, readScroll)).toMatchObject({ row: 1 });
});

test('C in the comments keeps the next letters from running hotkeys', () => {
  const window = new EventTarget();
  const comments = new FakeElement('.beside[data-comments]');
  const noKeys = scrollKeys();

  const keydown = (key: string) =>
    Object.assign(new Event('keydown', { cancelable: true }), {
      key,
      ...plain,
      isComposing: false,
      composedPath: () => [comments],
    }) as unknown as KeyboardEvent;

  const asked: string[] = [];

  const send = (pressed: string) => {
    asked.push(pressed);
  };

  vi.useFakeTimers();
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window));
  press(comments as unknown as HTMLElement, keydown('c'), send, noKeys);

  const next = keydown('u');

  window.dispatchEvent(next);

  expect({ asked, isIgnored: next.defaultPrevented }).toEqual({
    asked: ['reviewComment'],
    isIgnored: true,
  });

  vi.runAllTimers();
  vi.useRealTimers();
});
