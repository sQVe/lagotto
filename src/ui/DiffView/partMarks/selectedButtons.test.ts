import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { selectedButtons } from './selectedButtons.ts';

/** An element that only keeps what is set on it. */
class FakeElement extends EventTarget {
  readonly dataset = {};
  readonly style = { setProperty: () => {} };
  readonly classList = { add: () => {} };
  readonly children: FakeElement[] = [];
  hidden = false;
  inert = false;

  append(...added: FakeElement[]) {
    this.children.push(...added);
  }

  setAttribute() {}
}

beforeEach(() => {
  vi.useFakeTimers();

  vi.stubGlobal('document', {
    createElement: () => new FakeElement(),
    createElementNS: () => new FakeElement(),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Shows the buttons, and sends what the pointer does on the code beside them. */
const prepare = async () => {
  const node = new FakeElement();
  const canvas = new FakeElement();

  const { show } = selectedButtons({
    node: node as unknown as HTMLElement,
    canvas: canvas as unknown as HTMLElement,
    signal: new AbortController().signal,
    mounted: new Map(),
    marks: { isViewed: () => false, linesIn: () => Promise.resolve(undefined) },
    selected: () => [],
    aboutSelected: () => Promise.resolve({ first: { block: {}, row: 0 } } as never),
    noteName: () => false,
    depthOf: () => 0,
    rowHeight: () => 0,
    scrollPosition: () => 0,
    physicalScrollTop: () => 0,
    mark: () => {},
    comment: () => {},
  });

  show();
  await vi.advanceTimersByTimeAsync(0);

  const send = (type: string, detail: number, clientX: number) => {
    node.dispatchEvent(Object.assign(new Event(type), { detail, clientX, clientY: 0 }));
  };

  return {
    click: (detail: number) => {
      send('click', detail, 100);
    },
    moveTo: (x: number) => {
      send('pointermove', 0, x);
    },
    takesClicks: () => canvas.children.map(({ inert }) => !inert),
  };
};

test('clicks that follow a double-click go to the code under the buttons that it brought up', async () => {
  const { click, takesClicks } = await prepare();

  click(1);
  expect(takesClicks()).toEqual([true]);

  click(2);
  expect(takesClicks()).toEqual([false]);

  vi.advanceTimersByTime(400);
  click(3);
  vi.advanceTimersByTime(400);
  expect(takesClicks()).toEqual([false]);

  vi.advanceTimersByTime(100);
  expect(takesClicks()).toEqual([true]);
});

test('the buttons take a click as soon as the pointer moves on after a double-click', async () => {
  const { click, moveTo, takesClicks } = await prepare();

  click(2);
  moveTo(103);
  expect(takesClicks()).toEqual([false]);

  moveTo(110);
  expect(takesClicks()).toEqual([true]);
});
