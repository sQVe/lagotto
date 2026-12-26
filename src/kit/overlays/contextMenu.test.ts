import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { watch } from './contextMenu.ts';

/** An element that opens the menu of a file and can have the focus. */
class FakeElement extends EventTarget {
  readonly dataset: Record<string, string> = { menu: 'file' };
  readonly isConnected = true;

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
