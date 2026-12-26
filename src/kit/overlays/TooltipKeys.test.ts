import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { TooltipMessage, watchTips } from './Tooltip.ts';

class FakeElement extends EventTarget {
  readonly dataset: Record<string, string>;

  constructor(dataset: Record<string, string> = {}) {
    super();
    this.dataset = dataset;
  }

  hasAttribute(): boolean {
    return false;
  }

  getBoundingClientRect(): object {
    return { x: 0, y: 0, width: 20, height: 20 };
  }
}

class FakeField extends FakeElement {}

class FakeIcon extends FakeElement {}

class FakeObserver {
  observe(): void {}

  disconnect(): void {}
}

const cart = new FakeElement({ tip: 'src/cart.ts' });
const price = new FakeElement({ tip: 'src/price.ts' });
const total = new FakeElement({ tip: 'src/total.ts' });
const page = Object.assign(new EventTarget(), { documentElement: new EventTarget() });
let closing = new AbortController();
let focused = cart;
let shown: string[] = [];

beforeEach(() => {
  closing = new AbortController();
  shown = [];

  vi.stubGlobal('document', page);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('HTMLInputElement', FakeField);
  vi.stubGlobal('SVGElement', FakeIcon);
  vi.stubGlobal('MutationObserver', FakeObserver);

  watchTips((message) => {
    if (TooltipMessage.guards.FocusedByKey(message)) {
      shown.push(message.tip.name);
    }
  }, closing.signal);
});

afterEach(() => {
  closing.abort();
  vi.unstubAllGlobals();
});

const fire = (type: string, keys: { key?: string; repeat?: boolean } = {}) => {
  const target = focused;

  page.dispatchEvent(Object.assign(new Event(type), { composedPath: () => [target], ...keys }));
};

const click = (element: FakeElement) => {
  fire('pointerdown');
  focused = element;
};

/** Holds a key, which moves the focus to each of these in turn, and lets go of it. */
const press = (key: string, ...path: readonly FakeElement[]) => {
  for (const [step, next] of path.entries()) {
    fire('keydown', { key, repeat: step > 0 });
    focused = next;
  }

  fire('keyup', { key });
};

test.for(['PageDown', 'PageUp', 'Home', 'ArrowUp'])(
  '%s shows no tooltip for a clicked file that keeps the focus',
  (key) => {
    click(cart);
    press(key, cart);
    press(key, cart);

    expect(shown).toEqual([]);
  },
);

test('Page Down shows no tooltip when the list draws the clicked file anew out of sight', () => {
  click(cart);
  press('PageDown', new FakeElement(cart.dataset));

  expect(shown).toEqual([]);
});

test('a key that moves the focus shows the tooltip of what has it now', () => {
  click(cart);
  press('ArrowDown', price);
  press('Tab', cart);

  expect(shown).toEqual(['src/price.ts', 'src/cart.ts']);
});

test('a held key shows the tooltip where it stops, also at the end of the list', () => {
  click(cart);
  press('ArrowDown', price, total, total);

  expect(shown).toEqual(['src/total.ts']);
});

test('going back shows the tooltip when Shift is released before Tab', () => {
  click(price);
  fire('keydown', { key: 'Shift' });
  fire('keydown', { key: 'Tab' });
  focused = cart;
  fire('keyup', { key: 'Shift' });
  fire('keyup', { key: 'Tab' });

  expect(shown).toEqual(['src/cart.ts']);
});
