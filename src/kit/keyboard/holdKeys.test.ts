import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { holdKeys } from './holdKeys.ts';

class FakeKeyboardEvent extends Event {
  readonly key: string;

  constructor(type: string, { key }: { key: string }) {
    super(type, { cancelable: true });
    this.key = key;
  }
}

const frames: (() => void)[] = [];
let page = new EventTarget();

const type = (key: string) => {
  const event = new FakeKeyboardEvent('keydown', { key });

  page.dispatchEvent(event);

  return event.defaultPrevented;
};

beforeEach(() => {
  page = new EventTarget();
  frames.length = 0;
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('requestAnimationFrame', (next: () => void) => frames.push(next));
  vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent);
  vi.stubGlobal('HTMLElement', Map);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('types what came too early in what opened, without the keys that would run a row', () => {
  const typed: string[] = [];
  const place = new EventTarget();
  const opened: HTMLElement[] = [];

  place.addEventListener('keydown', (event) => {
    if (event instanceof FakeKeyboardEvent) {
      typed.push(event.key);
    }
  });

  holdKeys(() => opened[0]);
  expect([type(' '), type('v'), type('Enter'), type('Escape')]).toEqual([true, true, true, false]);
  frames.shift()?.();
  expect(typed).toEqual([]);

  opened.push(place as unknown as HTMLElement);
  frames.shift()?.();
  expect(typed).toEqual(['v']);
  expect(type('v')).toBe(false);
});

test('lets the keys go when the reader goes on to a field', () => {
  holdKeys(() => undefined);
  type('v');

  // The field is only in the path, as it is for a field in a shadow root.
  class Field {
    matches = (selector: string) => selector.includes('input');
  }

  vi.stubGlobal('HTMLElement', Field);

  vi.spyOn(FakeKeyboardEvent.prototype, 'composedPath').mockReturnValue([
    new Field() as unknown as EventTarget,
    page,
  ]);

  expect(type('v')).toBe(false);
});

test('lets the keys go when nothing opens', () => {
  holdKeys(() => undefined);

  while (frames.length > 0) {
    frames.shift()?.();
  }

  expect(type('v')).toBe(false);
});
