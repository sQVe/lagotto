import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { setMenu, watch } from './contextMenu.ts';

/** An element that opens the menu of a file and can have the focus. */
class FakeElement extends EventTarget {
  readonly dataset: Record<string, string> = { menu: 'file' };
  readonly isConnected = true;
  isContentEditable = false;

  matches(): boolean {
    return false;
  }

  getBoundingClientRect(): object {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  closest(): null {
    return null;
  }

  focus(): void {
    page.activeElement = this;
  }
}

class FakeMouseEvent extends Event {}

const page: EventTarget & { activeElement?: FakeElement | undefined } = new EventTarget();

beforeEach(() => {
  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('MouseEvent', FakeMouseEvent);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const rightClick = (element: FakeElement) => {
  const event = new FakeMouseEvent('contextmenu', { cancelable: true });
  const path = [element, page];

  page.dispatchEvent(Object.assign(event, { composedPath: () => path }));
};

test('takes the mark off a row and gives the focus back when it ends with an open menu', () => {
  const row = new FakeElement();
  const mount = new AbortController();
  const show = watch(() => undefined, mount.signal);

  row.focus();
  rightClick(row);
  show(true);
  page.activeElement = undefined;

  expect(row.dataset).toHaveProperty('menuOpen');

  mount.abort();

  expect(row.dataset).not.toHaveProperty('menuOpen');
  expect(page.activeElement).toBe(row);
});

test.each([
  [false, 1],
  [true, 0],
])('Shift+F10 opens the menu around it, but not from a text field (%s)', (isField, opened) => {
  const row = new FakeElement();
  const field = new FakeElement();
  const mount = new AbortController();
  const send = vi.fn<() => void>();
  const press = new Event('keydown', { cancelable: true });

  field.isContentEditable = isField;
  watch(send, mount.signal);

  page.dispatchEvent(
    Object.assign(press, { key: 'F10', shiftKey: true, composedPath: () => [field, row, page] }),
  );

  expect(send).toHaveBeenCalledTimes(opened);
  expect(press.defaultPrevented).toBe(!isField);
  mount.abort();
});

test('only a picked action runs on the row that opened the menu', () => {
  const row = new FakeElement();
  const mount = new AbortController();
  const show = watch(() => undefined, mount.signal);
  const picked = vi.fn<() => void>();

  setMenu(row, 'gap', 40, picked);
  rightClick(row);
  show(true);
  show(false);
  expect(picked).not.toHaveBeenCalled();
  rightClick(row);
  show(true);
  show(false, true);
  expect(picked).toHaveBeenCalledTimes(1);
  mount.abort();
});
