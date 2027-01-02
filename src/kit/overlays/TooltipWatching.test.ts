import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { TooltipMessage, watchTips } from './Tooltip.ts';

interface Drawn {
  readonly innerText: string;
  readonly scrollWidth?: number;
}

class FakeElement extends EventTarget {
  readonly dataset: Record<string, string>;
  readonly innerText: string = '';
  readonly scrollWidth: number = 20;
  readonly clientWidth: number = 20;

  constructor(dataset: Record<string, string> = {}) {
    super();
    this.dataset = dataset;
  }

  hasAttribute(): boolean {
    return false;
  }

  querySelectorAll(): readonly FakeElement[] {
    return [];
  }

  getBoundingClientRect(): object {
    return { x: 0, y: 0, width: 20, height: 20 };
  }
}

/** An element that draws text, in a box 20 pixels wide. */
const drawn = (tip: Record<string, string>, { innerText, scrollWidth = 20 }: Drawn) =>
  Object.assign(new FakeElement(tip), { innerText, scrollWidth });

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
let pointed: (string | null)[] = [];
let moves = 0;
let anchors: unknown[] = [];

beforeEach(() => {
  closing = new AbortController();
  shown = [];
  pointed = [];
  moves = 0;
  anchors = [];

  vi.stubGlobal('document', page);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('HTMLInputElement', FakeField);
  vi.stubGlobal('SVGElement', FakeIcon);
  vi.stubGlobal('MutationObserver', FakeObserver);

  watchTips((message) => {
    if (TooltipMessage.guards.FocusedByKey(message)) {
      shown.push(message.tip.name);
    } else if (TooltipMessage.guards.PointedAt(message)) {
      pointed.push(message.tip?.name ?? null);
      anchors.push(message.tip?.anchor);
    } else if (TooltipMessage.guards.MovedWithin(message)) {
      moves += 1;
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

const moveOver = (element: FakeElement, movementX = 1, clientX = 0) => {
  const move = {
    composedPath: () => [element],
    buttons: 0,
    movementX,
    movementY: 0,
    clientX,
    clientY: 50,
  };

  page.dispatchEvent(Object.assign(new Event('mousemove'), move));
};

test('tells of each move within an element, but not of one that the page makes', () => {
  moveOver(cart);
  moveOver(cart);
  moveOver(cart, 0);

  expect(pointed).toEqual(['src/cart.ts']);
  expect(moves).toBe(1);
});

test('a tip of a large element follows the pointer', () => {
  const band = new FakeIcon({ tip: 'Moved', tipAt: 'pointer' });

  moveOver(band, 1, 300);
  moveOver(band, 1, 320);

  expect(anchors).toMatchObject([
    { x: 300, y: 50, width: 0 },
    { x: 320, y: 50, width: 0 },
  ]);
});

test.for([
  ['the same text', { tip: 'main' }, 'main'],
  ['a path with its name first', { tip: 'src/cart/price.ts' }, 'price.ts\nsrc/cart'],
  ['a detail that shows too', { tip: 'src', tipDetail: '4 files' }, 'src\n4 files'],
] as const)('says nothing that the element shows in full: %s', ([, tip, innerText]) => {
  moveOver(drawn(tip, { innerText }));

  expect(pointed).toEqual([null]);
});

test.for([
  ['text that is cut off', { tip: 'main' }, { innerText: 'main', scrollWidth: 21 }],
  ['a detail', { tip: 'main', tipDetail: 'Modified' }, { innerText: 'main' }],
  ['the slash of an address', { tip: '/main' }, { innerText: 'main' }],
  ['a hotkey', { tip: 'main', tipKeys: 'O' }, { innerText: 'main' }],
  ['the name of an icon', { tip: 'main' }, { innerText: '' }],
] as const)('says what the element does not show: %s', ([, tip, look]) => {
  moveOver(drawn(tip, look));

  expect(pointed).toEqual([tip.tip]);
});

test('looks again at what is cut off after the window gets another size', () => {
  const name = drawn({ tip: 'main' }, { innerText: 'main' });

  moveOver(name);
  name.scrollWidth = 21;
  globalThis.window.dispatchEvent(new Event('resize'));
  moveOver(name);

  expect(pointed).toEqual([null, 'main']);
});
