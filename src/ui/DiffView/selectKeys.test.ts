import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { onMac } from '../../kit/keyboard/platform.ts';
import type { Side } from './layout/place.ts';
import type { Block } from './layout/reviewLayout.ts';
import type { Stop } from './layout/stops.ts';
import { wholeLines } from './selection/codeRange.ts';
import type { Hunk } from './selection/picks.ts';
import { selection } from './selection/selection.ts';
import { watchSelecting } from './selectKeys.ts';

/** A drawn page: where it starts in the window, and how many lines each version has. */
interface Page extends Record<Side, number> {
  readonly top: number;
}

interface Given {
  readonly pages?: readonly number[];
  readonly drawn?: readonly Page[];
  readonly hunk?: Hunk;
  readonly aside?: boolean;
  readonly leaveChange?: () => boolean;
  readonly escaped?: () => void;
  /** Waits before the change is read. */
  readonly read?: Promise<undefined>;
}

type Held = Partial<Pick<KeyboardEvent, 'shiftKey' | 'ctrlKey'>>;

const lineHeight = 20;

class FakeElement extends EventTarget {
  readonly dataset: Record<string, string> = {};
  shadowRoot: unknown = null;
  children: FakeElement[] = [];
  /** Where it starts and ends in the window. */
  readonly area = { top: 0, bottom: 0 };
  readonly scrolls: number[] = [];

  closest(selector: string) {
    return selector === '[data-page]' && this.dataset.page !== undefined ? this : null;
  }

  matches() {
    return false;
  }

  contains(other: unknown) {
    return other === this;
  }

  querySelectorAll(selector: string) {
    return selector === 'diffs-container' ? this.children : [];
  }

  getBoundingClientRect() {
    return this.area;
  }

  setAttribute() {}

  focus() {}

  scrollBy(_: number, distance: number) {
    this.scrolls.push(distance);
  }
}

/** A drawn page, where every line is in one column with a version of its own. */
const drawPage = ({ top, ...sides }: Page, page: number) => {
  const host = new FakeElement();

  const rowsOf = (count: number) =>
    Array.from({ length: count }, (_, line) => {
      const start = top + line * lineHeight;

      return Object.assign(new FakeElement(), {
        area: { top: start, bottom: start + lineHeight },
      });
    });

  const rows = { left: rowsOf(sides.left), right: rowsOf(sides.right) };

  host.dataset.page = String(page);
  host.area.top = top;
  host.area.bottom = top + Math.max(sides.left, sides.right) * lineHeight;

  host.shadowRoot = {
    querySelectorAll: (selector: string) => {
      if (!selector.includes('[data-line]')) {
        return [];
      }

      return selector.startsWith('[data-deletions]') ? rows.left : rows.right;
    },
  };

  return host;
};

const page = new EventTarget();

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Node', FakeElement);
  vi.stubGlobal('CSS', { highlights: new Map() });
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));

  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      body: new FakeElement(),
      getSelection: () => ({ removeAllRanges: () => {} }),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const line = (at: number, side: Side = 'right', of = 0) =>
  wholeLines(side, { page: of, line: at }, { page: of, line: at });

const change = (at: number, side: Side = 'right', of = 0): Hunk => ({
  kind: 'code',
  ranges: [line(at, side, of)],
});

const press = async (key: string, held: Held = {}, target: unknown = document.body) => {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key,
    shiftKey: true,
    composedPath: () => [target],
    ...held,
  });

  document.dispatchEvent(Object.defineProperty(event, 'target', { value: target }));
  await new Promise(setImmediate);

  return event.defaultPrevented;
};

const prepare = ({
  drawn = [{ top: 0, left: 10, right: 10 }],
  pages = [0],
  hunk,
  aside = false,
  leaveChange = () => false,
  escaped = () => {},
  read = Promise.resolve(undefined),
}: Given = {}) => {
  const node = Object.assign(new FakeElement(), { children: drawn.map(drawPage) });
  const element = node as unknown as HTMLElement;
  const { signal } = new AbortController();
  let clicked: Hunk | undefined;

  const selecting = selection(
    element,
    element,
    () => Promise.resolve(''),
    signal,
    new WeakMap(),
    () => undefined,
    () => pages,
    () => 0,
    () => {},
    () => {},
    () => {},
    () => () => Promise.resolve(clicked),
    () => {},
  );

  watchSelecting({
    root: element,
    node: element,
    dock: new FakeElement() as unknown as HTMLElement,
    aside,
    signal,
    selection: selecting,
    rowHeight: () => lineHeight,
    blocks: () => pages.map((of) => ({ page: of, rows: [], top: of * 1000 }) as unknown as Block),
    scroller: { viewHeight: () => 200, seek: (top) => node.scrolls.push(top) },
    reading: { here: () => (hunk ? ({} as Stop) : undefined) },
    marks: { hunkOf: () => read.then(() => hunk) },
    buttons: { leave: leaveChange },
    escaped,
  });

  const selected = () =>
    selecting
      .selected()
      .map((part) =>
        part.kind === 'code'
          ? `${part.side} ${part.first.page}:${part.first.line}-${part.last.page}:${part.last.line}`
          : part.kind,
      );

  /** Ctrl+clicks the edge of a change. */
  const add = async (picked: Hunk) => {
    clicked = picked;

    node.dispatchEvent(
      Object.assign(new Event('pointerdown'), {
        button: 0,
        ctrlKey: !onMac,
        metaKey: onMac,
        composedPath: () => [],
      }),
    );

    await new Promise(setImmediate);
  };

  return { node, selected, add };
};

test('starts with the first line of the current change', async () => {
  const { selected } = prepare({ hunk: change(4) });

  await press('ArrowDown');

  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('starts in the old version when the change only takes lines away', async () => {
  const { selected } = prepare({ hunk: change(3, 'left') });

  await press('ArrowDown');

  expect(selected()).toEqual(['left 0:3-0:3']);
});

test('starts with the first whole line on screen when no change is there', async () => {
  const { selected } = prepare({ drawn: [{ top: -50, left: 0, right: 10 }] });

  await press('ArrowDown');

  expect(selected()).toEqual(['right 0:3-0:3']);
});

test('adds a line below, and takes it away again', async () => {
  const { selected } = prepare({ hunk: change(4) });

  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowDown');

  expect(selected()).toEqual(['right 0:4-0:6']);

  await press('ArrowUp');

  expect(selected()).toEqual(['right 0:4-0:5']);
});

test('turns around at the line where it started', async () => {
  const { selected } = prepare({ hunk: change(4) });

  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowUp');
  await press('ArrowUp');

  expect(selected()).toEqual(['right 0:3-0:4']);
});

test('goes on into the next page, past one without lines of that version', async () => {
  const { selected } = prepare({
    pages: [0, 1, 2],
    drawn: [
      { top: 0, left: 0, right: 2 },
      { top: 40, left: 2, right: 0 },
      { top: 80, left: 0, right: 2 },
    ],
    hunk: change(1),
  });

  await press('ArrowDown');
  await press('ArrowDown');

  expect(selected()).toEqual(['right 0:1-2:0']);
});

test('starts on the next page when this one has no line of that version', async () => {
  const { selected } = prepare({
    pages: [0, 1],
    drawn: [
      { top: 0, left: 5, right: 2 },
      { top: 100, left: 0, right: 3 },
    ],
    hunk: {
      kind: 'code',
      ranges: [wholeLines('right', { page: 0, line: 2 }, { page: 1, line: 0 })],
    },
  });

  await press('ArrowDown');

  expect(selected()).toEqual(['right 1:0-1:0']);
});

test('starts in the old version when nothing of the new one is in the change', async () => {
  const { selected } = prepare({
    pages: [0, 1],
    drawn: [
      { top: 0, left: 5, right: 2 },
      { top: 100, left: 2, right: 3 },
    ],
    hunk: {
      kind: 'code',
      ranges: [
        wholeLines('left', { page: 0, line: 4 }, { page: 1, line: 1 }),
        wholeLines('right', { page: 0, line: 2 }, { page: 1, line: -1 }),
      ],
    },
  });

  await press('ArrowDown');

  expect(selected()).toEqual(['left 0:4-0:4']);
});

test('scrolls back to lines that are no longer drawn, and leaves them as they are', async () => {
  const { node, selected, add } = prepare({ pages: [0, 1] });

  await add(change(3, 'right', 1));

  await press('ArrowDown');

  expect(selected()).toEqual(['right 1:3-1:3']);
  expect(node.scrolls).toEqual([1000]);
});

test('takes the arrows pressed while the change is read', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowDown');
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual(['right 0:4-0:6']);
});

test('selects nothing when Escape comes before the change is read', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('ArrowDown');
  await press('Escape', { shiftKey: false });
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual([]);
});

test('stays on the last line of what is drawn', async () => {
  const { selected } = prepare({ pages: [0, 1], hunk: change(9) });

  await press('ArrowDown');
  await press('ArrowDown');

  expect(selected()).toEqual(['right 0:9-0:9']);
});

test('goes on from the end of a change that was selected whole', async () => {
  const { selected, add } = prepare();

  await add({
    kind: 'code',
    ranges: [wholeLines('right', { page: 0, line: 2 }, { page: 0, line: 4 })],
  });

  await press('ArrowDown');

  expect(selected()).toEqual(['right 0:2-0:5']);
});

test('keeps the other version of a change that was selected whole', async () => {
  const { selected, add } = prepare();

  await add({ kind: 'code', ranges: [line(2, 'left'), line(3)] });

  await press('ArrowDown');
  await press('ArrowDown');

  expect(selected()).toEqual(['left 0:2-0:2', 'right 0:3-0:5']);
});

test('scrolls to keep the line on screen, with one more below it', async () => {
  const { node } = prepare({ hunk: change(8) });

  await press('ArrowDown');

  expect(node.scrolls).toEqual([]);

  await press('ArrowDown');

  expect(node.scrolls).toEqual([lineHeight]);
});

test('leaves the arrows alone without Shift, or with another key held', async () => {
  const { selected } = prepare({ hunk: change(4) });

  expect(await press('ArrowDown', { shiftKey: false })).toBe(false);
  expect(await press('ArrowDown', { ctrlKey: true })).toBe(false);
  expect(selected()).toEqual([]);
});

test('leaves the arrows to what has the focus outside the diff', async () => {
  const { selected } = prepare({ hunk: change(4) });

  expect(await press('ArrowDown', {}, new FakeElement())).toBe(false);
  expect(selected()).toEqual([]);
});

test('leaves the arrows to the main diff when it is beside it without the focus', async () => {
  const { node, selected } = prepare({ hunk: change(4), aside: true });

  expect(await press('ArrowDown')).toBe(false);
  expect(await press('ArrowDown', {}, node)).toBe(true);
  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('Escape lets go of one thing at a time: the lines, the clicked change, then the rest', async () => {
  const letGo: string[] = [];
  const isClicked = [true, false];

  const { selected } = prepare({
    hunk: change(4),
    leaveChange: () => {
      letGo.push('change');

      return isClicked.shift() ?? false;
    },
    escaped: () => letGo.push('rest'),
  });

  await press('ArrowDown');
  await press('Escape', { shiftKey: false });

  expect(selected()).toEqual([]);
  expect(letGo).toEqual([]);

  await press('Escape', { shiftKey: false });

  expect(letGo).toEqual(['change']);

  await press('Escape', { shiftKey: false });

  expect(letGo).toEqual(['change', 'change', 'rest']);
});
