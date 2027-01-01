import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Stop } from '../layout/stops.ts';
import { selectedButtons } from './selectedButtons.ts';

interface Given {
  readonly selected?: readonly unknown[];
  readonly viewed?: boolean;
}

/** An element that only keeps what is set on it. */
class FakeElement extends EventTarget {
  readonly dataset = {};
  readonly style = { setProperty: () => {} };
  readonly classList = { add: () => {} };
  children: FakeElement[] = [];
  parent: FakeElement | undefined;
  ariaLabel = '';
  hidden = false;
  inert = false;

  append(...added: FakeElement[]) {
    for (const element of added) {
      element.remove();
      element.parent = this;
      this.children.push(element);
    }
  }

  remove() {
    if (this.parent) {
      this.parent.children = this.parent.children.filter((child) => child !== this);
    }
  }

  focus() {}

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

const settle = () => vi.advanceTimersByTimeAsync(0);

const stopAt = (row: number) =>
  ({ block: { index: 0, top: 0, file: {} }, row, line: row }) as unknown as Stop;

/** Shows the buttons, and sends what the pointer does on the code beside them. */
const prepare = async ({ selected = [{}], viewed = false }: Given = {}) => {
  const node = new FakeElement();
  const canvas = new FakeElement();
  const marked: unknown[] = [];
  const now = { selected, stop: stopAt(1) };
  const lineDepthOf = vi.fn<(place: unknown, side: unknown) => number>(() => 0);

  const buttons = selectedButtons({
    node: node as unknown as HTMLElement,
    canvas: canvas as unknown as HTMLElement,
    signal: new AbortController().signal,
    mounted: new Map(),
    marks: {
      isViewed: () => viewed,
      linesIn: () => Promise.resolve(undefined),
      linesOf: () => Promise.resolve({ old: [], new: [[1, 1]] }),
      endOf: () => undefined,
    },
    selected: () => now.selected as never,
    current: () => now.stop,
    stops: { again: ({ row }) => (row === now.stop.row ? now.stop : stopAt(row)) },
    aboutHere: () => Promise.resolve({ first: { block: {}, row: 0 } } as never),
    noteName: () => false,
    lineDepthOf,
    rowHeight: () => 0,
    scrollPosition: () => 0,
    physicalScrollTop: () => 0,
    presses: () => ({ pressButton: (stop) => marked.push(stop) }),
    comment: () => {},
  });

  buttons.show();
  await settle();

  const send = (type: string, detail: number, clientX: number) => {
    node.dispatchEvent(Object.assign(new Event(type), { button: 0, detail, clientX, clientY: 0 }));
  };

  return {
    ...buttons,
    now,
    marked,
    /** The version whose line the buttons are beside. */
    side: () => lineDepthOf.mock.lastCall?.[1],
    click: (detail: number) => {
      send('click', detail, 100);
    },
    moveTo: (x: number) => {
      send('pointermove', 0, x);
    },
    takesClicks: () => canvas.children.map(({ inert }) => !inert),
    /** The names of the buttons on screen. */
    shown: () =>
      canvas.children.flatMap(({ children }) => children.map(({ ariaLabel }) => ariaLabel)),
    pressMark: () => {
      canvas.children[0]?.children[1]?.dispatchEvent(new Event('click'));
    },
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

test('the buttons are beside the version that has the selected text', async () => {
  const { side } = await prepare({ selected: [{ kind: 'code', side: 'left' }] });

  expect(side()).toBe('left');
});

test('a change that was clicked at its edge has the buttons until the reader goes elsewhere', async () => {
  const { now, open, place, shown } = await prepare({ selected: [] });

  expect(shown()).toEqual([]);

  open(now.stop);
  await settle();
  // New heights make the stops anew.
  now.stop = stopAt(1);
  place();

  expect(shown()).toEqual(['Comment', 'Mark change as viewed']);

  now.stop = stopAt(2);
  place();
  now.stop = stopAt(1);
  place();

  expect(shown()).toEqual([]);
});

test('the check marks the change that was clicked, and says when that takes the mark away', async () => {
  const { marked, now, open, pressMark, shown } = await prepare({
    selected: [],
    viewed: true,
  });

  open(now.stop);
  await settle();
  pressMark();

  expect(shown()).toEqual(['Comment', 'Mark change as not viewed']);
  expect(marked).toEqual([now.stop]);
});

test('leaving a change takes its buttons away, also while its lines are read', async () => {
  const { now, leave, open, shown } = await prepare({ selected: [] });

  open(now.stop);
  await settle();
  leave();

  expect(shown()).toEqual([]);

  open(now.stop);
  leave();
  await settle();

  expect(shown()).toEqual([]);
});

test('the buttons of selected lines do not go back to the change that was clicked before', async () => {
  const { now, open, show, shown } = await prepare({ selected: [] });

  open(now.stop);
  await settle();
  now.selected = [{}];
  show();
  await settle();
  now.selected = [];
  show();
  await settle();

  expect(shown()).toEqual([]);
});
