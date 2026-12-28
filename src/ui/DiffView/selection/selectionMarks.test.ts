import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { selectedLine } from './painted.ts';
import { selection } from './selection.ts';

/** An element that knows only what is asked for when one of its lines is selected. */
class FakeElement extends EventTarget {
  readonly dataset: Record<string, string> = {};
  readonly text: string;
  root: FakeRoot | undefined;
  pages: readonly { readonly shadowRoot: FakeRoot }[] = [];

  constructor(text = '') {
    super();
    this.text = text;
  }

  hasAttribute(name: string) {
    return name === 'data-line';
  }

  matches() {
    return false;
  }

  focus() {
    page.activeElement = this;
  }

  closest() {
    return null;
  }

  contains(other: unknown) {
    return other === this;
  }

  getRootNode() {
    return this.root;
  }

  querySelectorAll(selector: string) {
    return selector === 'diffs-container' ? this.pages : [];
  }
}

/** A drawn page with one line. */
class FakeRoot {
  readonly row: FakeElement;
  readonly host = { closest: () => ({ dataset: { page: '0' } }) };

  constructor(row: FakeElement) {
    this.row = row;
  }

  querySelectorAll(selector: string) {
    return selector.includes('[data-line]') ? [this.row] : [];
  }
}

const page = { activeElement: undefined as unknown };
const highlights = new Map<string, Set<unknown>>();
let closing = new AbortController();

beforeEach(() => {
  closing = new AbortController();
  highlights.clear();
  page.activeElement = undefined;
  vi.stubGlobal('CSS', { highlights });
  vi.stubGlobal('Highlight', Set);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('ShadowRoot', FakeRoot);
  vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
  vi.stubGlobal('addEventListener', () => {});

  vi.stubGlobal(
    'document',
    Object.assign(page, {
      getSelection: () => null,
      createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => {
        let text = '';

        return {
          selectNodeContents: (row: FakeElement) => {
            text = row.text;
          },
          setEnd: (_node: FakeElement, offset: number) => {
            text = text.slice(0, offset);
          },
          toString: () => text,
        };
      },
    }),
  );
});

afterEach(() => {
  closing.abort();
  vi.unstubAllGlobals();
});

const openDiff = (text: string) => {
  const row = new FakeElement(text);
  const node = new FakeElement();
  const shadowRoot = new FakeRoot(row);

  row.root = shadowRoot;
  node.pages = [Object.assign(shadowRoot.host, { shadowRoot })];

  const element = node as unknown as HTMLElement;

  const { paint, clear, selectIn } = selection(
    element,
    element,
    async () => '',
    closing.signal,
    new WeakMap(),
    () => undefined,
    () => [0],
    () => 0,
    () => undefined,
    () => undefined,
    () => undefined,
    () => undefined,
    () => {},
  );

  const select = () => {
    selectIn(row as unknown as HTMLElement, 0, text.length);
  };

  return { node, row, paint, clear, select };
};

const markedText = () => Array.from(highlights.get('review') ?? [], String);

test('keeps what is selected in a diff marked until it is cleared there', () => {
  const main = openDiff('main');
  const beside = openDiff('beside');

  main.select();
  beside.select();
  expect(markedText()).toEqual(['main', 'beside']);

  beside.clear();
  expect(markedText()).toEqual(['main']);

  main.clear();
  expect(markedText()).toEqual([]);
});

test('marks selected text once, however often it is drawn', () => {
  const { select, paint } = openDiff('main');

  select();
  paint();

  expect(markedText()).toEqual(['main']);
});

test('reads the text to search for from the diff that Ctrl+C copies from', () => {
  const main = openDiff('main');
  const beside = openDiff('beside');

  main.select();
  beside.select();
  // Scrolling draws the other one again.
  main.paint();
  expect(selectedLine()).toBe('beside');

  page.activeElement = main.node;
  expect(selectedLine()).toBe('main');
});

test('searches for the selection on offer while the pointer is still down', () => {
  const { node, row } = openDiff('main');

  openDiff('beside').select();

  Object.assign(page, {
    caretPositionFromPoint: (offset: number) => ({ offsetNode: row, offset }),
  });

  const drag = (type: string, clientX: number) => {
    const event = Object.assign(new Event(type), {
      button: 0,
      buttons: 1,
      clientX,
      composedPath: () => [row, node],
    });

    node.dispatchEvent(event);
  };

  drag('pointerdown', 0);
  drag('pointermove', row.text.length);
  expect(node.dataset.menu).toBe('selection');
  expect(selectedLine()).toBe('main');
});
