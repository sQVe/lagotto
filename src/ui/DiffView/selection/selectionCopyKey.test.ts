import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { onMac } from '../../../kit/keyboard/platform.ts';
import { selection } from './selection.ts';
import type { Selection } from './selection.ts';

interface Diff {
  readonly node: FakeElement;
  readonly select: (text: string) => Promise<void>;
  readonly clear: Selection['clear'];
}

/** An element that only knows which selectors it matches. */
class FakeElement extends EventTarget {
  readonly dataset: Record<string, string> = {};
  readonly #selectors: readonly string[];

  constructor(...selectors: readonly string[]) {
    super();
    this.#selectors = selectors;
  }

  contains(other: unknown) {
    return other === this;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => this.#selectors.includes(part.trim()));
  }

  closest(selector: string): this | null {
    return this.matches(selector) ? this : null;
  }

  querySelectorAll(): readonly FakeElement[] {
    return [];
  }

  focus() {}
}

class FakeClipboardItem {
  readonly data: Record<string, Promise<Blob>>;

  constructor(data: Record<string, Promise<Blob>>) {
    this.data = data;
  }
}

const page = new FakeElement();
let copies: Promise<string>[] = [];
let elsewhere = { text: '', isCollapsed: true };
let closing = new AbortController();

beforeEach(() => {
  copies = [];
  elsewhere = { text: '', isCollapsed: true };
  closing = new AbortController();

  const windowTarget = new EventTarget();

  const textIn = async (item: FakeClipboardItem | undefined) => {
    const blob = await item?.data['text/plain'];

    return blob?.text() ?? '';
  };

  const write = async ([item]: readonly FakeClipboardItem[]) => {
    copies.push(textIn(item));
  };

  vi.stubGlobal('addEventListener', windowTarget.addEventListener.bind(windowTarget));
  vi.stubGlobal('dispatchEvent', windowTarget.dispatchEvent.bind(windowTarget));

  const getSelection = () => ({
    isCollapsed: elsewhere.isCollapsed,
    toString: () => elsewhere.text,
    removeAllRanges: () => {
      elsewhere = { text: '', isCollapsed: true };
    },
  });

  vi.stubGlobal('document', Object.assign(page, { getSelection, activeElement: page }));
  vi.stubGlobal('CSS', { highlights: new Map() });
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('ClipboardItem', FakeClipboardItem);
  vi.stubGlobal('navigator', { clipboard: { write } });
});

afterEach(() => {
  closing.abort();
  vi.unstubAllGlobals();
});

const openDiff = (): Diff => {
  const node = new FakeElement('.diff');
  const element = node as unknown as HTMLElement;

  let text = '';

  const { clear } = selection(
    element,
    element,
    async () => '',
    closing.signal,
    new WeakMap(),
    () => undefined,
    () => [],
    () => 0,
    () => undefined,
    () => undefined,
    () => undefined,
    () => () => Promise.resolve({ kind: 'blocks', blocks: [], text }),
    () => {},
  );

  return {
    node,
    clear,
    /** Ctrl+clicks the edge of a change in a document. */
    async select(next) {
      clear();
      text = next;

      node.dispatchEvent(
        Object.assign(new Event('pointerdown'), {
          button: 0,
          ctrlKey: !onMac,
          metaKey: onMac,
          composedPath: () => [],
        }),
      );

      await new Promise(setImmediate);
    },
  };
};

/** Presses Ctrl+C in an element, maybe with Shift, and tells whether the browser still handles it. */
const pressCopy = (shiftKey: boolean, around: readonly FakeElement[]) => {
  const path = [...around, page, globalThis];

  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key: 'c',
    ctrlKey: true,
    metaKey: false,
    shiftKey,
    composedPath: () => path,
  });

  Object.assign(page, { activeElement: path[0] });
  Object.defineProperty(event, 'target', { value: path[0] });

  for (const target of path) {
    target.dispatchEvent(event);
  }

  return !event.defaultPrevented;
};

const press = (...around: readonly FakeElement[]) => pressCopy(false, around);

const button = new FakeElement('button');
const menu = new FakeElement('[role="menu"]');

test('Ctrl+C copies what is selected in the diff that has the focus', async () => {
  const { node, select } = openDiff();

  await select('const total = 1;');

  expect(press(node)).toBe(false);
  expect(await Promise.all(copies)).toEqual(['const total = 1;']);
});

test('Ctrl+Shift+C copies nothing', async () => {
  const { node, select } = openDiff();

  await select('const total = 1;');

  expect(pressCopy(true, [node])).toBe(true);
  expect(copies).toEqual([]);
});

test.each([
  ['a button outside the diff', [button]],
  ['an open menu', [new FakeElement('[role="menuitem"]'), menu]],
  ['nothing', []],
])('Ctrl+C copies what is selected in the diff while %s has the focus', async (_, around) => {
  await openDiff().select('const total = 1;');

  expect(press(...around)).toBe(false);
  expect(await Promise.all(copies)).toEqual(['const total = 1;']);
});

test.each([
  ['a text field', [new FakeElement('textarea')]],
  ['a button in a dialog', [button, new FakeElement('dialog')]],
])('leaves Ctrl+C in %s to the browser', async (_, around) => {
  await openDiff().select('const total = 1;');

  expect(press(...around)).toBe(true);
  expect(copies).toEqual([]);
});

test('leaves Ctrl+C in a comment to the browser', async () => {
  const { node, select } = openDiff();

  await select('const total = 1;');

  expect(press(new FakeElement('textarea', '.comment'), node)).toBe(true);
  expect(copies).toEqual([]);
});

test('leaves Ctrl+C to the browser when text outside the diff is selected', async () => {
  await openDiff().select('const total = 1;');
  elsewhere = { text: 'feature-branch', isCollapsed: false };

  expect(press(button)).toBe(true);
  expect(copies).toEqual([]);
});

test('leaves Ctrl+C in the diff to the browser when text was selected after the code', async () => {
  const { node, select } = openDiff();

  await select('const total = 1;');
  elsewhere = { text: 'feature-branch', isCollapsed: false };

  expect(press(node)).toBe(true);
  expect(copies).toEqual([]);
});

test('Ctrl+C copies what is selected in the diff after text outside it', async () => {
  elsewhere = { text: 'feature-branch', isCollapsed: false };
  await openDiff().select('const total = 1;');

  expect(press(button)).toBe(false);
  expect(await Promise.all(copies)).toEqual(['const total = 1;']);
});

test('keeps the text that is selected in a field with the focus', async () => {
  elsewhere = { text: 'feature-branch', isCollapsed: false };
  Object.assign(page, { activeElement: new FakeElement('textarea') });
  await openDiff().select('const total = 1;');

  expect(elsewhere.text).toBe('feature-branch');
});

test.each([
  ['only empty space', { text: '\n', isCollapsed: false }],
  ['text in a field without the focus', { text: 'cart', isCollapsed: true }],
])('Ctrl+C copies what is selected in the diff while the browser selected %s', async (_, own) => {
  await openDiff().select('const total = 1;');
  elsewhere = own;

  expect(press(button)).toBe(false);
  expect(await Promise.all(copies)).toEqual(['const total = 1;']);
});

test('leaves Ctrl+C to the browser when nothing is selected in the diff', async () => {
  const { select, clear } = openDiff();

  expect(press(button)).toBe(true);

  await select('const total = 1;');
  clear();

  expect(press(button)).toBe(true);
  expect(copies).toEqual([]);
});

test('leaves Ctrl+C to a menu that copies for itself', async () => {
  await openDiff().select('const total = 1;');

  page.addEventListener(
    'keydown',
    (event) => {
      event.preventDefault();
    },
    { once: true },
  );

  press(menu);

  expect(copies).toEqual([]);
});

test('Ctrl+C outside two diffs copies from the one that was selected in last', async () => {
  const main = openDiff();
  const beside = openDiff();

  await main.select('main');
  await beside.select('beside');
  press(button);
  await main.select('main again');
  press(button);
  main.clear();
  press(button);

  expect(await Promise.all(copies)).toEqual(['beside', 'main again', 'beside']);
});

test('Ctrl+C in one of two diffs copies what is selected there', async () => {
  const main = openDiff();
  const beside = openDiff();

  await main.select('main');
  await beside.select('beside');

  expect(press(main.node)).toBe(false);
  expect(await Promise.all(copies)).toEqual(['main']);
});

test('Ctrl+C in a diff with nothing selected copies from the other', async () => {
  const main = openDiff();
  const beside = openDiff();

  await main.select('main');

  expect(press(beside.node)).toBe(false);
  expect(await Promise.all(copies)).toEqual(['main']);
});
