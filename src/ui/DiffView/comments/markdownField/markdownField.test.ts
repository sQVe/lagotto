import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { markdownField } from './markdownField.ts';

const doNothing = () => {};

/** Holds other elements and can have the focus. The editor draws in it. */
class FakeElement extends EventTarget {
  readonly ownerDocument: FakePage;
  readonly nodeType: number;
  readonly childNodes: FakeElement[] = [];
  readonly style = {};
  readonly attributes = [];
  parentNode: FakeElement | null = null;

  constructor(ownerDocument: FakePage, nodeType: number) {
    super();
    this.ownerDocument = ownerDocument;
    this.nodeType = nodeType;
  }

  get firstChild(): FakeElement | null {
    return this.childNodes[0] ?? null;
  }

  insertBefore(child: FakeElement, next: FakeElement | null) {
    const at = next === null ? this.childNodes.length : this.childNodes.indexOf(next);

    child.parentNode = this;
    this.childNodes.splice(at, 0, child);
  }

  appendChild(child: FakeElement) {
    this.insertBefore(child, null);
  }

  getAttribute() {
    return null;
  }

  setAttribute() {}

  contains(other: unknown) {
    return other === this;
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }
}

class FakePage extends EventTarget {
  readonly head = new FakeElement(this, 1);
  activeElement: FakeElement | null = null;

  createElement() {
    return new FakeElement(this, 1);
  }

  createTextNode() {
    return new FakeElement(this, 3);
  }

  getSelection() {
    return null;
  }

  hasFocus() {
    return true;
  }
}

class FakeObserver {
  observe() {}

  disconnect() {}

  takeRecords() {
    return [];
  }
}

let page = new FakePage();

beforeEach(() => {
  page = new FakePage();

  const browser = Object.assign(new EventTarget(), {
    document: page,
    requestAnimationFrame: doNothing,
  });

  vi.stubGlobal('document', page);
  vi.stubGlobal('window', browser);
  vi.stubGlobal('MutationObserver', FakeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A field where the reader wrote something. */
const written = () => {
  const saved: string[] = [];

  const field = markdownField({
    text: 'Keep',
    label: 'Comment',
    describedBy: undefined,
    readPicture: () => Promise.resolve(''),
    type: (text) => {
      saved.push(text);
    },
  });

  field.select(4, 4);
  field.keepPlace().insert('this');
  field.focus();

  const { activeElement } = page;

  /** The browser asks for this before it undoes or redoes, and does so itself unless told not to. */
  const ask = (inputType: string) => {
    const event = Object.assign(new Event('beforeinput', { cancelable: true }), { inputType });

    activeElement?.dispatchEvent(event);

    return event.defaultPrevented;
  };

  return { field, saved, ask };
};

test('an undo in the field takes back what was written there, and a redo brings it back', () => {
  const { field, ask } = written();

  expect(ask('historyUndo')).toBe(true);
  expect(field.text()).toBe('Keep');
  expect(ask('historyRedo')).toBe(true);
  expect(field.text()).toBe('Keep this ');
});

test('an undo elsewhere in the page changes nothing in the field', () => {
  const { field, saved, ask } = written();

  page.createElement().focus();

  expect(ask('historyUndo')).toBe(true);
  expect(field.text()).toBe('Keep this ');
  expect(saved).toEqual(['Keep this ']);
});

test('a redo elsewhere in the page changes nothing in the field', () => {
  const { field, saved, ask } = written();

  ask('historyUndo');
  page.createElement().focus();

  expect(ask('historyRedo')).toBe(true);
  expect(field.text()).toBe('Keep');
  expect(saved).toEqual(['Keep this ', 'Keep']);
});
