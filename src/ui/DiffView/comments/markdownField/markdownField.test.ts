import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { attachmentMarkdown } from '../../../../core/attachments/attachments.ts';
import { markdownField } from './markdownField.ts';

const doNothing = () => {};

/** Holds other elements and can have the focus. The editor draws in it. */
class FakeElement extends EventTarget {
  readonly ownerDocument: FakePage;
  readonly nodeType: number;
  readonly nodeValue: string | null;
  readonly childNodes: FakeElement[] = [];
  readonly style = {};
  readonly attributes = [];
  readonly dataset = {};
  parentNode: FakeElement | null = null;

  constructor(ownerDocument: FakePage, nodeType: number, nodeValue: string | null = null) {
    super();
    this.nodeValue = nodeValue;
    this.ownerDocument = ownerDocument;
    this.nodeType = nodeType;
  }

  get firstChild(): FakeElement | null {
    return this.childNodes[0] ?? null;
  }

  get nextSibling(): FakeElement | null {
    const siblings = this.parentNode?.childNodes ?? [];

    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  removeChild(child: FakeElement) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
  }

  insertBefore(child: FakeElement, next: FakeElement | null) {
    const at = next === null ? this.childNodes.length : this.childNodes.indexOf(next);

    child.parentNode = this;
    this.childNodes.splice(at, 0, child);
  }

  appendChild(child: FakeElement) {
    this.insertBefore(child, null);
  }

  append() {}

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

  createTextNode(text: string) {
    return new FakeElement(this, 3, text);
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

/** Presses a key in the field with the focus, together with Ctrl, and says whether it was used. */
const pressCtrl = (key: string) => {
  const keyCode = key.toUpperCase().codePointAt(0);

  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key,
    keyCode,
    ctrlKey: true,
    altKey: false,
    metaKey: false,
    shiftKey: false,
  });

  page.activeElement?.dispatchEvent(event);

  return event.defaultPrevented;
};

/** A field with a text, and the cursor at a place in it. */
const openAt = (text: string, cursor: number) => {
  const { field, ask } = written();

  page.createElement().focus();
  field.replace(text);
  field.select(cursor, cursor);
  field.focus();

  return { field, ask, press: pressCtrl };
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

test.each([
  ['Ctrl+W deletes the word before the cursor', 'w', 'First\none  three'],
  ['Ctrl+U deletes back to the start of the line', 'u', 'First\n three'],
  ['Ctrl+D deletes the next character', 'd', 'First\none twothree'],
])('%s, and an undo brings it back', (_name, key, text) => {
  const before = 'First\none two three';
  const { field, ask, press } = openAt(before, 13);

  expect(press(key)).toBe(true);
  expect(field.text()).toBe(text);
  ask('historyUndo');
  expect(field.text()).toBe(before);
});

test('Ctrl+E goes to the end of the line', () => {
  const { field, press } = openAt('one two\nthree', 2);

  expect(press('e')).toBe(true);
  expect(field.selected()).toEqual({ from: 7, to: 7 });
});

test.each(['w', 'u'])('Ctrl+%s at the start of a line joins it to the one before', (key) => {
  const { field, press } = openAt('one\ntwo', 4);

  press(key);

  expect(field.text()).toBe('onetwo');
});

test.each([
  ['w', 'Keep '],
  ['u', ''],
])('an undo after Ctrl+%s keeps what was typed just before it', (key, left) => {
  const { field, ask } = written();

  expect(pressCtrl(key)).toBe(true);
  expect(field.text()).toBe(left);
  ask('historyUndo');
  expect(field.text()).toBe('Keep this ');
});

test('Ctrl+W deletes an attached picture whole, also with a space in its path', () => {
  const path = '/home/me/My files/attachments/' + 'a'.repeat(32) + '/shot.png';
  const picture = attachmentMarkdown({ path, isPicture: true });
  const { field, press } = openAt('See ' + picture, 4 + picture.length);

  press('w');

  expect(field.text()).toBe('See ');
});
