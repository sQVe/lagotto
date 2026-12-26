import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { resizing } from '../src/ui/DiffView/arranging/resizing.ts';
import { markdownField } from '../src/ui/DiffView/comments/markdownField/markdownField.ts';
import { laidOut } from '../src/ui/DiffView/layout/laidOut.ts';
import { layout } from '../src/ui/DiffView/layout/reviewLayout.ts';
import { readingSpot } from '../src/ui/DiffView/scroll/readingSpot.ts';
import { scroller } from '../src/ui/DiffView/scroll/scroller.ts';

type Heard = (entries: readonly ResizeObserverEntry[], observer: FakeResizeObserver) => void;

const windowHeight = 400;
const lineHeight = 20;
const codeHeight = 200;
const doNothing = () => {};

let frames: (() => void)[] = [];
let observers: FakeResizeObserver[] = [];
let commentHeight = lineHeight;
let scrollToCursor = doNothing;

/** Where the line with the cursor ends in the review. The first file ends there too. */
const cursor = () => codeHeight + commentHeight;

/** Hears of a new height at the end of a frame. All that is observed is as high as the comment. */
class FakeResizeObserver {
  readonly #heard: Heard;
  #height: number | undefined;

  constructor(heard: Heard) {
    this.#heard = heard;
    observers.push(this);
  }

  observe() {
    this.#height = 0;
  }

  disconnect() {
    this.#height = undefined;
  }

  tell() {
    if (this.#height !== undefined && this.#height !== commentHeight) {
      this.#height = commentHeight;
      this.#heard([], this);
    }
  }
}

class FakeMutationObserver {
  observe() {}

  disconnect() {}

  takeRecords() {
    return [];
  }
}

/** What the editor draws in. Only the line with the cursor has a place on screen. */
class FakeElement extends EventTarget {
  readonly ownerDocument = document;
  readonly childNodes: FakeElement[] = [];
  readonly style = {};
  readonly attributes = [];
  readonly nodeType: number;
  readonly nodeValue: string | null;
  parentNode: FakeElement | null = null;

  constructor(nodeType = 1, nodeValue: string | null = null) {
    super();
    this.nodeType = nodeType;
    this.nodeValue = nodeValue;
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

  contains() {
    return false;
  }

  getBoundingClientRect() {
    return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
  }

  focus() {
    Object.assign(this.ownerDocument, { activeElement: this });
  }

  closest() {
    return this;
  }

  scrollIntoView() {
    scrollToCursor();
  }
}

/** Like in a browser, animation comes first, and then the observers in the order they were made. */
const drawFrame = () => {
  for (const action of frames.splice(0)) {
    action();
  }

  for (const observer of Array.from(observers)) {
    observer.tell();
  }
};

beforeEach(() => {
  frames = [];
  observers = [];
  commentHeight = lineHeight;

  const textBox = { width: 1, height: 1 };

  const page = Object.assign(new EventTarget(), {
    head: { insertBefore: doNothing },
    createElement: () => new FakeElement(),
    createTextNode: (text: string) => new FakeElement(3, text),
    createRange: () => ({
      setStart: doNothing,
      setEnd: doNothing,
      getClientRects: () => [textBox],
    }),
    getSelection: () => null,
    hasFocus: () => true,
  });

  const browser = Object.assign(new EventTarget(), {
    document: page,
    requestAnimationFrame: (action: () => void) => frames.push(action),
    cancelAnimationFrame: doNothing,
    getComputedStyle: () => ({}),
  });

  vi.stubGlobal('document', page);
  vi.stubGlobal('window', browser);
  vi.stubGlobal('Window', vi.fn());
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('MutationObserver', FakeMutationObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Pastes in a comment at the end of the first file, and says where on screen the cursor then is. */
const pasteInComment = (text: string, rowsBelow: readonly number[]) => {
  const track = { style: { height: '' } };
  let scrollTop = 0;

  const pane = {
    clientHeight: windowHeight,
    get scrollTop() {
      return scrollTop;
    },
    set scrollTop(top) {
      const end = Number.parseFloat(track.style.height) - windowHeight;

      scrollTop = Math.max(0, Math.min(top, end));
    },
  };

  // SAFETY: Only the height and the place of the scroll bar are used.
  const drawn = { node: pane as HTMLElement, track: track as HTMLElement };

  const files = [10, ...rowsBelow].map((rows, index) => ({
    path: index + '.ts',
    label: 'Modified',
    kind: 'change',
    additions: rows,
    deletions: 0,
    first: index,
    pages: [rows],
  }));

  const heights = new Map([[0, cursor()]]);

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const laid = laidOut(() => layout(files, new Set(), heights, documents));
  const scrolling = scroller({ ...drawn, laid, moved: doNothing });

  const spot = readingSpot({
    ...drawn,
    laid,
    mounted: new Map(),
    scroller: scrolling,
    rowHeight: () => lineHeight,
    topFor: laid.startOf,
  });

  const sizes = resizing({
    ...drawn,
    signal: new AbortController().signal,
    laid,
    scroller: scrolling,
    spot,
    isCurrentWhole: () => true,
    width: { isSame: () => true, renew: () => false },
    heights: {
      forget: doNothing,
      isDrawn: () => true,
      read: () => {
        heights.set(0, cursor());

        return true;
      },
    },
    screen: {
      draw: doNothing,
      drawnTop: () => -1,
      expectSize: doNothing,
      expectsSize: () => false,
    },
    settling: { settle: doNothing },
    hidden: () => ({ followFocus: doNothing, isFollowing: () => false }),
  });

  scrollToCursor = () => {
    pane.scrollTop = Math.max(pane.scrollTop, cursor() - windowHeight);
  };

  scrolling.resize();
  new ResizeObserver(sizes.follow).observe(drawn.node);

  const field = markdownField({
    text: 'See:',
    label: 'Comment',
    describedBy: undefined,
    readPicture: () => Promise.resolve(''),
    type: (typed) => {
      commentHeight = typed.split('\n').length * lineHeight;
    },
  });

  field.focus();
  drawFrame();

  const paste = Object.assign(new Event('paste'), { clipboardData: { getData: () => text } });

  document.activeElement?.dispatchEvent(paste);
  drawFrame();
  sizes.close();

  return cursor() - pane.scrollTop;
};

const longText = Array.from({ length: 80 }, (_, at) => 'Line ' + at).join('\n');

test('keeps the cursor in sight after a long paste above another file', () => {
  expect(pasteInComment(longText, [500])).toBe(windowHeight);
});

test('keeps the cursor in sight after a long paste in the last file', () => {
  expect(pasteInComment(longText, [])).toBe(windowHeight);
});
