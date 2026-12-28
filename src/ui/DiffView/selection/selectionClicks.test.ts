import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Passage } from './passage.ts';
import { selection } from './selection.ts';

/** An element that knows its text and the selectors that find it or something around it. */
class FakeElement extends EventTarget {
  readonly dataset: Record<string, string> = {};
  readonly textContent: string;
  readonly #matches: readonly string[];
  readonly #root: unknown;

  constructor(matches: readonly string[], textContent = '', root?: unknown) {
    super();
    this.#matches = matches;
    this.textContent = textContent;
    this.#root = root;
  }

  closest(selector: string) {
    return this.#matches.includes(selector) ? this : null;
  }

  hasAttribute(name: string) {
    return this.#matches.includes(`[${name}]`);
  }

  contains(other: unknown) {
    return other === this;
  }

  getRootNode() {
    return this.#root;
  }

  querySelectorAll() {
    return [];
  }

  focus() {}
}

/** A drawn page of code. */
class FakePage {
  readonly host = new FakeElement(['[data-page]']);
  readonly rows: readonly FakeElement[];

  constructor(lines: readonly string[]) {
    this.host.dataset.page = '0';
    this.rows = lines.map((line) => new FakeElement(['[data-line]'], line, this));
  }

  querySelectorAll() {
    return this.rows;
  }
}

let caret: { readonly offsetNode: unknown; readonly offset: number } | undefined;

const page = new EventTarget();

/** Lets go of the text that the browser itself selected, such as in a comment. */
const dropText = vi.fn<() => void>();

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Node', FakeElement);
  vi.stubGlobal('ShadowRoot', FakePage);
  vi.stubGlobal('Highlight', Set);
  vi.stubGlobal('CSS', { highlights: new Map() });
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));

  vi.stubGlobal('document', {
    getSelection: () => ({ removeAllRanges: dropText }),
    caretPositionFromPoint: () => caret && { ...caret, getClientRect: () => null },
    createRange: () => {
      let length = 0;

      return {
        selectNodeContents: () => {},
        setEnd: (_: unknown, offset: number) => {
          length = offset;
        },
        toString: () => ' '.repeat(length),
      };
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  dropText.mockClear();
});

const prepare = (
  passages: readonly (readonly [FakeElement, Passage])[] = [],
  edgeAt: Parameters<typeof selection>[11] = () => undefined,
) => {
  const node = new FakeElement([]);
  const element = node as unknown as HTMLElement;

  const { selected } = selection(
    element,
    element,
    () => Promise.resolve(''),
    new AbortController().signal,
    new WeakMap(passages) as unknown as WeakMap<Element, Passage>,
    () => undefined,
    () => [0],
    () => 0,
    () => {},
    () => {},
    () => {},
    edgeAt,
    () => {},
  );

  /** Clicks a character of an element some times, each time this many pixels further. */
  const click = (target: FakeElement, offset: number, times: number, drift = 0) => {
    const send = (type: string, to: EventTarget, detail: number, clientX: number) => {
      const event = Object.assign(new Event(type), {
        button: 0,
        detail,
        clientX,
        clientY: 0,
        composedPath: () => [target],
      });

      to.dispatchEvent(Object.defineProperty(event, 'target', { value: target }));
    };

    caret = { offsetNode: target, offset };

    for (let time = 1; time <= times; time++) {
      send('pointerdown', node, 0, 0);
      send('pointerup', page, 0, drift);
      send('click', node, time, drift);

      if (time === 2) {
        send('dblclick', node, time, drift);
      }
    }
  };

  return { selected, click };
};

const code = new FakePage(['const total = 0;\n', '  total += item;\n']);
const [first = code.host, second = code.host] = code.rows;

const inCode = (from: number, to: number) => ({
  kind: 'code',
  side: 'right',
  first: { page: 0, line: 1, offset: from },
  last: { page: 0, line: 1, offset: to },
  pages: [0],
});

test.each([
  ['once', 1, []],
  ['twice', 2, [inCode(2, 7)]],
  ['three times', 3, [inCode(0, 16)]],
])('a word in code that is clicked %s', (_, times, selects) => {
  const { selected, click } = prepare();

  click(second, 4, times);

  expect(selected()).toEqual(selects);
});

test('a line that is selected with a third click goes before text selected elsewhere', () => {
  const { click } = prepare();

  click(second, 4, 2);
  dropText.mockClear();
  click(second, 4, 3);

  expect(dropText).toHaveBeenCalled();
});

test('a third click that turns into a drag selects no line', () => {
  const { selected, click } = prepare();

  click(second, 4, 3, 20);

  expect(selected()).toEqual([]);
});

const texts = [
  'A title',
  'Some words in a paragraph.',
  'let one = 1;\nlet two = 2;\nlet three = 3;',
];

test.each([
  ['a paragraph', 1, 6, [0, 26]],
  ['the first line of a code block', 2, 0, [0, 12]],
  ['the end of a line in a code block', 2, 25, [13, 25]],
  ['the last line of a code block', 2, 30, [26, 40]],
] as const)('a third click selects %s', (_, line, offset, [from, to]) => {
  const element = new FakeElement(['.prose'], texts[line]);
  const { selected, click } = prepare([[element, { rows: texts, line }]]);

  click(element, offset, 3);

  expect(selected()).toEqual([{ kind: 'prose', rows: texts, first: line, last: line, from, to }]);
});

test('a click at the edge of a change selects nothing, and clears what was selected', async () => {
  const read = vi.fn<() => Promise<undefined>>(() => Promise.resolve(undefined));
  const { selected, click } = prepare([], (event) => (event.target === first ? read : undefined));

  click(second, 4, 2);
  expect(selected()).toHaveLength(1);

  click(first, 0, 1);

  expect(selected()).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});
