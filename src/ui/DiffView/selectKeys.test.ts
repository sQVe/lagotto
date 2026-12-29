import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { onMac } from '../../kit/keyboard/platform.ts';
import type { Layout, Side } from './layout/place.ts';
import type { Block } from './layout/reviewLayout.ts';
import type { Stop } from './layout/stops.ts';
import type { ChangedLine } from './partMarks/leftLines.ts';
import { linesOf, wholeLines } from './selection/codeRange.ts';
import type { CodeRange } from './selection/codeRange.ts';
import type { Hunk } from './selection/picks.ts';
import { selection } from './selection/selection.ts';
import { watchSelecting } from './selectKeys.ts';

/** A drawn page: where it starts in the window, and how many lines each version has. */
interface Page extends Record<Side, number> {
  readonly top: number;
  /** Whether no line of it changed. */
  readonly unchanged?: boolean;
}

interface Given {
  readonly pages?: readonly number[];
  readonly drawn?: readonly Page[];
  readonly hunk?: Hunk;
  /** The other lines of that change, and which of all its lines are viewed. */
  readonly more?: readonly CodeRange[];
  readonly viewed?: readonly number[];
  /** The lines of the next change of the file. */
  readonly next?: readonly number[];
  readonly aside?: boolean;
  readonly leaveChange?: () => boolean;
  readonly escaped?: () => void;
  readonly layout?: Layout;
  /** Waits before the change is read. */
  readonly read?: Promise<undefined>;
}

type Held = Partial<Pick<KeyboardEvent, 'shiftKey' | 'ctrlKey' | 'repeat'>>;

const lineHeight = 20;

class FakeElement extends EventTarget {
  readonly dataset: Record<string, string> = {};
  shadowRoot: unknown = null;
  children: FakeElement[] = [];
  /** Where it starts and ends in the window. */
  readonly area = { top: 0, bottom: 0 };
  readonly scrolls: number[] = [];
  root: unknown = null;

  constructor(readonly selector = '') {
    super();
  }

  closest(selector: string) {
    const isPage = selector === '[data-page]' && this.dataset.page !== undefined;

    return isPage || this.matches(selector) ? this : null;
  }

  matches(selector: string) {
    return this.selector !== '' && selector === this.selector;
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

  getRootNode(): unknown {
    return this.root;
  }

  focus() {}

  scrollBy(_: number, distance: number) {
    this.scrolls.push(distance);
  }
}

class FakeShadowRoot {
  constructor(
    readonly host: FakeElement,
    readonly querySelectorAll: (selector: string) => readonly FakeElement[],
  ) {}
}

/** A drawn page, where every line is in one column with a version of its own. */
const drawPage = ({ top, unchanged = false, ...sides }: Page, page: number) => {
  const host = new FakeElement();
  const lineType = unchanged ? 'context' : 'change-addition';

  const rowsOf = (count: number, part: string) =>
    Array.from({ length: count }, (_, line) => {
      const start = top + line * lineHeight;

      return Object.assign(new FakeElement(part), {
        area: { top: start, bottom: start + lineHeight },
        dataset: { lineType },
      });
    });

  const rows = {
    left: rowsOf(sides.left, '[data-deletions]'),
    right: rowsOf(sides.right, '[data-additions]'),
  };

  host.dataset.page = String(page);
  host.area.top = top;
  host.area.bottom = top + Math.max(sides.left, sides.right) * lineHeight;

  host.shadowRoot = new FakeShadowRoot(host, (selector) => {
    if (!selector.includes('[data-line]') || selector.startsWith('[data-unified]')) {
      return [];
    }

    return selector.startsWith('[data-deletions]') ? rows.left : rows.right;
  });

  for (const row of [...rows.left, ...rows.right]) {
    row.root = host.shadowRoot;
  }

  return host;
};

/** The drawn lines that a range takes in. */
const linesIn = (
  { side, first, last }: CodeRange,
  drawn: readonly Page[],
  viewed: readonly number[],
): readonly ChangedLine[] =>
  drawn.flatMap((sides, of) =>
    Array.from({ length: sides[side] }, (_, at) => ({
      side,
      page: of,
      line: at,
      top: of,
      row: at,
      isViewed: viewed.includes(at),
    })).filter(({ line: at }) => {
      const isAfterFirst = of === first.page ? at >= first.line : of > first.page;
      const isBeforeLast = of === last.page ? at <= last.line : of < last.page;

      return isAfterFirst && isBeforeLast;
    }),
  );

const page = new EventTarget();

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Node', FakeElement);
  vi.stubGlobal('ShadowRoot', FakeShadowRoot);
  vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
  vi.stubGlobal('Highlight', Set);
  vi.stubGlobal('CSS', { highlights: new Map() });
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));

  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      body: new FakeElement(),
      getSelection: () => ({ removeAllRanges: () => {} }),
      createRange: () => ({ selectNodeContents: () => {} }),
      createTreeWalker: () => ({ nextNode: () => null }),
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
  more = [],
  viewed = [],
  next = [],
  layout = 'split',
  aside = false,
  leaveChange = () => false,
  escaped = () => {},
  read = Promise.resolve(undefined),
}: Given = {}) => {
  const node = Object.assign(new FakeElement(), { children: drawn.map(drawPage) });
  const element = node as unknown as HTMLElement;
  const { signal } = new AbortController();
  let clicked: Hunk | undefined;
  const picks: (readonly number[])[] = [];
  const ranges = hunk?.kind === 'code' ? [...hunk.ranges, ...more] : [];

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

  const { goOn } = watchSelecting({
    root: element,
    node: element,
    dock: new FakeElement() as unknown as HTMLElement,
    aside,
    signal,
    selection: selecting,
    rowHeight: () => lineHeight,
    blocks: () => pages.map((of) => ({ page: of, rows: [], top: of * 1000 }) as unknown as Block),
    scroller: { viewHeight: () => 200, seek: (top) => node.scrolls.push(top) },
    layout: () => layout,
    reading: { here: () => (hunk ? ({} as Stop) : undefined), now: () => undefined },
    marks: {
      changedIn: () => read.then(() => ranges.flatMap((range) => linesIn(range, drawn, viewed))),
      changeAt: ({ line: at }) =>
        next.includes(at) ? { block: { index: 0 } as Block, row: at } : undefined,
    },
    stops: { at: (place) => place as Stop, numberOf: () => 1 },
    pick: (index, number) => picks.push([index, number]),
    buttons: { leave: leaveChange },
    report: { escaped },
  });

  /** Selects some characters of a line, as a drag does. */
  const drag = (at: number) => {
    const host = node.children[0] as unknown as HTMLElement;

    selecting.selectIn(linesOf(host.shadowRoot!, 'right')[at]!, 1, 2);
  };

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

  return { node, picks, selected, drag, add, goOn };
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

test('starts with no line when the first one is below the screen', async () => {
  const { selected } = prepare({ drawn: [{ top: 200, left: 0, right: 10 }] });

  await press('ArrowDown');

  expect(selected()).toEqual([]);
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

const plain = { shiftKey: false };

test.for([
  ['V', plain],
  ['Shift+V', {}],
] as const)('%s selects the first line of a change that is not viewed', async ([, held]) => {
  const { selected } = prepare({ hunk: change(4), viewed: [], more: [line(5), line(6)] });

  expect(await press('v', held)).toBe(true);
  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('V selects nothing at a change in a rendered document', async () => {
  const { selected } = prepare({ hunk: { kind: 'blocks', blocks: [], text: '' } });

  await press('v', plain);

  expect(selected()).toEqual([]);
});

test('V passes the lines that are viewed', async () => {
  const { selected } = prepare({ hunk: change(4), viewed: [4, 5], more: [line(5), line(6)] });

  await press('v', plain);

  expect(selected()).toEqual(['right 0:6-0:6']);
});

test('V takes the whole lines of code that was dragged over', async () => {
  const { selected, drag } = prepare({ hunk: change(9) });

  drag(2);
  await press('v', plain);
  await press('j', plain);

  expect(selected()).toEqual(['right 0:3-0:3']);
});

test.for([
  ['J', 'j', 'right 0:5-0:5'],
  ['K', 'k', 'right 0:3-0:3'],
  ['the down arrow', 'ArrowDown', 'right 0:5-0:5'],
  ['the up arrow', 'ArrowUp', 'right 0:3-0:3'],
] as const)('%s moves the selection by a line', async ([, key, there]) => {
  const { selected } = prepare({ hunk: change(4) });

  await press('v', plain);

  expect(await press(key, plain)).toBe(true);
  expect(selected()).toEqual([there]);
});

test.for(['J', 'ArrowDown'])('lines that grew with Shift and %s go on growing', async (key) => {
  const { selected } = prepare({ hunk: change(4) });

  await press('v', plain);
  await press(key);
  await press('j', plain);

  expect(selected()).toEqual(['right 0:4-0:6']);

  await press('V');

  expect(selected()).toEqual([]);
});

test('Shift with an arrow starts lines that grow, also before the change is read', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('ArrowDown');
  await press('j', plain);
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual(['right 0:4-0:5']);
});

test('characters on the last line do not grow, so Shift+V still takes that line', async () => {
  const { selected, drag } = prepare({ hunk: change(4) });

  drag(9);
  await press('ArrowDown');
  await press('V');

  expect(selected()).toEqual(['right 0:9-0:9']);
});

test('characters that Shift with an arrow takes along go on growing', async () => {
  const { selected, drag } = prepare({ hunk: change(4) });

  drag(2);
  await press('ArrowDown');
  await press('j', plain);

  expect(selected()).toEqual(['right 0:2-0:4']);
});

test('Shift+J pressed right after V makes the lines grow', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('v', plain);
  await press('J');
  await press('j', plain);
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual(['right 0:4-0:6']);
});

test('J makes the change that it comes to the current one', async () => {
  const { picks, selected } = prepare({ hunk: change(4), next: [6] });

  await press('v', plain);
  await press('j', plain);

  expect(picks).toEqual([]);

  await press('j', plain);

  expect(selected()).toEqual(['right 0:6-0:6']);
  expect(picks).toEqual([[0, 1]]);
});

test('J pressed right after V waits for the first line', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('v', plain);

  expect(await press('j', plain)).toBe(true);
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual(['right 0:5-0:5']);
});

test('V selects nothing any more after a click elsewhere', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('v', plain);
  document.dispatchEvent(new Event('pointerdown'));
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual([]);
});

test.for(['j', 'k', 'J', 'h', 'l', 'PageDown', 'ArrowLeft'])(
  '%s is left alone while no lines are selected',
  async (key) => {
    const { selected, drag } = prepare({ hunk: change(4) });
    const held = { shiftKey: key === 'J' || key === 'PageDown' };

    expect(await press(key, held)).toBe(false);

    drag(2);

    expect(await press(key, held)).toBe(false);
    expect(selected()).toEqual(['right 0:2-0:2']);
  },
);

test.for([
  ['H', 'h', 'l'],
  ['the left arrow', 'ArrowLeft', 'ArrowRight'],
] as const)('%s goes to the old version, and back', async ([, there, back]) => {
  const { selected } = prepare({ hunk: change(4) });

  await press('v', plain);
  await press(there, plain);

  expect(selected()).toEqual(['left 0:4-0:4']);

  await press(back, plain);

  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('H goes to the last removed line above when the old version is shorter there', async () => {
  const { selected } = prepare({ drawn: [{ top: 0, left: 3, right: 10 }], hunk: change(6) });

  await press('v', plain);
  await press('h', plain);

  expect(selected()).toEqual(['left 0:2-0:2']);
});

test('H stays where the old version has nothing', async () => {
  const drawn = [{ top: 0, left: 3, right: 10, unchanged: true }];
  const { selected } = prepare({ drawn, hunk: change(6) });

  await press('v', plain);
  await press('h', plain);

  expect(selected()).toEqual(['right 0:6-0:6']);
});

test('H does nothing in one column', async () => {
  const { selected } = prepare({ hunk: change(4), layout: 'unified' });

  await press('v', plain);

  expect(await press('h', plain)).toBe(false);
  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('Shift+PageDown selects to the last line that is all on screen, and no further', async () => {
  const { node, selected } = prepare({ drawn: [{ top: 10, left: 0, right: 30 }], hunk: change(4) });

  await press('v', plain);
  await press('PageDown');

  expect(selected()).toEqual(['right 0:4-0:8']);
  expect(node.scrolls).toEqual([]);

  await press('PageDown');

  expect(selected()).toEqual(['right 0:4-0:8']);
});

test('Shift+PageUp selects to the first line that is all on screen', async () => {
  const { selected } = prepare({ drawn: [{ top: -30, left: 0, right: 30 }], hunk: change(6) });

  await press('v', plain);
  await press('PageUp');

  expect(selected()).toEqual(['right 0:2-0:6']);
});

test.for(['g', 'z', 'Z'])('a letter after %s does nothing', async (first) => {
  const { selected } = prepare({ hunk: change(4) });

  await press(first, plain);
  await press('v', plain);

  expect(selected()).toEqual([]);

  await press('v', plain);
  await press(first, plain);
  await press('j', plain);

  expect(selected()).toEqual(['right 0:4-0:4']);

  await press(first, plain);
  await press(first, plain);
  await press('j', plain);

  expect(selected()).toEqual(['right 0:5-0:5']);
});

test('V works right after Ctrl+Z, which is no first letter', async () => {
  const { selected } = prepare({ hunk: change(4) });

  await press('z', { ...plain, ctrlKey: true });
  await press('v', plain);

  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('letters work from the file list, but not from the area beside the diff', async () => {
  const { selected } = prepare({ hunk: change(4) });

  expect(await press('v', plain, new FakeElement('.beside'))).toBe(false);
  expect(selected()).toEqual([]);
  expect(await press('v', plain, new FakeElement())).toBe(true);
  expect(selected()).toEqual(['right 0:4-0:4']);
});

test.for([
  ['V', 'v', plain],
  ['Escape', 'Escape', plain],
] as const)('%s gives J back to the changes', async ([, key, held]) => {
  const { selected } = prepare({ hunk: change(4) });

  await press('v', plain);
  await press('J');
  await press(key, held);

  expect(await press('j', plain)).toBe(false);
  expect(selected()).toEqual([]);
});

test('V lets go of lines that were selected without it, and starts again after that', async () => {
  const { selected, add } = prepare({ hunk: change(4) });

  await add(change(7));
  await press('v', plain);

  expect(selected()).toEqual([]);

  await press('v', plain);

  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('V pressed twice before the change is read selects nothing', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('v', plain);
  await press('v', plain);
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual([]);
});

test('V held down keeps the line selected', async () => {
  const { selected } = prepare({ hunk: change(4) });

  await press('v', plain);

  expect(await press('v', { ...plain, repeat: true })).toBe(true);
  expect(selected()).toEqual(['right 0:4-0:4']);
});

test('J and K add and take away lines after Shift+V, from the line where the reader is', async () => {
  const { selected } = prepare({ hunk: change(4) });

  await press('v', plain);
  await press('j', plain);
  await press('V');

  expect(selected()).toEqual(['right 0:5-0:5']);

  await press('j', plain);
  await press('ArrowDown', plain);

  expect(selected()).toEqual(['right 0:5-0:7']);

  await press('k', plain);
  await press('k', plain);
  await press('k', plain);

  expect(selected()).toEqual(['right 0:4-0:5']);
});

test('Shift+V starts with the first line of the change, also before that is read', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('V');
  await press('j', plain);
  read.resolve(undefined);
  await new Promise(setImmediate);
  await press('j', plain);

  expect(selected()).toEqual(['right 0:4-0:6']);
});

test('Shift+V pressed twice before the change is read gives J back at once', async () => {
  const read = Promise.withResolvers<undefined>();
  const { selected } = prepare({ hunk: change(4), read: read.promise });

  await press('V');
  await press('V');

  expect(await press('j', plain)).toBe(false);
  read.resolve(undefined);
  await new Promise(setImmediate);

  expect(selected()).toEqual([]);
});

test('goes on growing after a jump to the edge of the screen and to the other version', async () => {
  const { selected } = prepare({ hunk: change(4) });

  await press('V');
  await press('PageDown');
  await press('k', plain);

  expect(selected()).toEqual(['right 0:4-0:8']);

  await press('h', plain);
  await press('k', plain);

  expect(selected()).toEqual(['left 0:7-0:8']);
});

test.for([
  ['V', plain],
  ['Shift+V', {}],
] as const)('%s lets go of lines that grow, and J moves again after that', async ([, held]) => {
  const { selected } = prepare({ hunk: change(4) });

  await press('V');
  await press('j', plain);
  await press('v', held);

  expect(selected()).toEqual([]);
  expect(await press('j', plain)).toBe(false);

  await press('v', plain);
  await press('j', plain);

  expect(selected()).toEqual(['right 0:5-0:5']);
});

test('J moves by a line again once something else is selected', async () => {
  const { selected, add } = prepare({ hunk: change(4) });

  await press('V');
  await add(change(7));
  await press('j', plain);

  expect(selected()).toEqual(['right 0:8-0:8']);
});

test('a mark goes on to the next line after V and J', async () => {
  const { selected, goOn } = prepare({ hunk: change(4) });

  await press('v', plain);
  await press('j', plain);
  goOn({ side: 'right', page: 0, line: 6 });

  expect(selected()).toEqual(['right 0:6-0:6']);
});

test.for([
  ['Shift+V and J', ['V', 'j']],
  ['V and Shift+J', ['v', 'J']],
  ['Shift with the down arrow', ['ArrowDown', 'ArrowDown']],
  ['V and Shift+PageDown', ['v', 'PageDown']],
] as const)('a mark lets go of lines that grew with %s', async ([, keys]) => {
  const { node, selected, goOn } = prepare({ hunk: change(4) });

  for (const key of keys) {
    await press(key, { shiftKey: key !== 'v' && key !== 'j' });
  }

  goOn({ side: 'right', page: 0, line: 9 });

  expect(selected()).toEqual([]);
  expect(node.scrolls).toHaveLength(1);
  expect(await press('j', plain)).toBe(false);
});
