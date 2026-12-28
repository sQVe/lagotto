import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { renderPictures } from './imagePreview.ts';

/** The hotkeys keep the open dialogs of a page. */
const page = new EventTarget();

class FakeElement extends EventTarget {
  readonly ownerDocument = page;
  readonly tag: string;
  readonly style = {};
  readonly dataset = {};
  readonly naturalWidth = 100;
  readonly naturalHeight = 70;
  children: FakeElement[] = [];
  ariaLabel = '';
  src = '';
  disabled = false;
  isOpen = false;

  constructor(tag: string) {
    super();
    this.tag = tag;
  }

  append(...children: readonly FakeElement[]) {
    this.children.push(...children);
  }

  replaceChildren(...children: readonly FakeElement[]) {
    this.children = [...children];
  }

  setAttribute() {}

  remove() {}

  focus() {}

  showModal() {
    this.isOpen = true;
  }

  close() {
    this.isOpen = false;
    this.dispatchEvent(new Event('close'));
  }

  /** Every element with this tag that is inside. */
  all(tag: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(child.tag === tag ? [child] : []),
      ...child.all(tag),
    ]);
  }
}

const address = 'data:image/png;base64,AA==';

let body = new FakeElement('body');

beforeEach(() => {
  body = new FakeElement('body');
  vi.stubGlobal('document', { body, createElement: (tag: string) => new FakeElement(tag) });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const draw = () => {
  const node = new FakeElement('div');

  // SAFETY: the container only needs a style and append.
  const container = node as unknown as HTMLElement;

  renderPictures(container, { after: address }, new AbortController().signal);

  return node;
};

test('a click on a picture shows it over the page, and another click closes it', () => {
  const node = draw();
  const [button] = node.all('button');

  expect(button?.disabled).toBe(true);
  node.all('img')[0]?.dispatchEvent(new Event('load'));
  expect(button?.disabled).toBe(false);
  button?.dispatchEvent(new Event('click'));

  const [dialog] = body.all('dialog');

  expect(dialog?.isOpen).toBe(true);
  expect(dialog?.ariaLabel).toBe('After');
  expect(dialog?.all('img')[0]?.src).toBe(address);

  dialog?.dispatchEvent(new Event('click'));
  expect(dialog?.isOpen).toBe(false);
});

test('a picture that cannot be drawn has nothing to enlarge', () => {
  const node = draw();

  expect(node.all('button')).toHaveLength(1);
  node.all('img')[0]?.dispatchEvent(new Event('error'));
  expect(node.all('button')).toHaveLength(0);
});
