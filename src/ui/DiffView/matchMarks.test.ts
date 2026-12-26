import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { gapStore } from './gaps/gaps.ts';
import { layout } from './layout/reviewLayout.ts';
import type { Documents } from './layout/reviewLayout.ts';
import { matchMarks, placeOf } from './matchMarks.ts';
import type { Search } from './matchMarks.ts';
import { compareDocuments } from './prose/markdown.ts';
import { reconstruct } from './prose/reconstruct.ts';

const file = {
  first: 0,
  path: 'a',
  pages: [96, 10],
  unified: { first: 2, pages: [96, 30], starts: { split: [], unified: [] } },
  label: 'Modified',
  kind: 'change',
  additions: 10,
  deletions: 0,
};

const documents = (): Documents => ({
  rendered: new Set(),
  loaded: new Map(),
  measured: new WeakMap(),
  estimates: new Map(),
});

const at = (line: number, kind: 'added' | 'removed' = 'added') => ({
  query: 'retry',
  lines: [
    {
      file: 1,
      kind,
      line,
      places: [
        [1, 4],
        [1, 20],
      ] as const,
      count: 1,
    },
  ],
  row: 0,
  nth: 0,
});

test.for([
  ['split', 1, 4],
  ['unified', 3, 20],
] as const)('finds the page and the row of a match in %s', ([arrangement, page, row]) => {
  const files = [file, { ...file, first: 10, unified: { ...file.unified, first: 12 } }];

  const { blocks } = layout(files, new Set(), new Map(), documents(), undefined, arrangement);

  const place = placeOf(at(100), blocks, arrangement);

  expect(place).toMatchObject({ block: { index: 1, page: 10 + page }, row });
});

const read = async () => '';

test('finds a match in hidden code that is open', () => {
  const source = {
    ...file,
    breaks: [1],
    gaps: [
      [1, 6, 4],
      [90, 95, 40],
      [140, 145],
    ] as const,
  };

  const readers = { old: async () => ({ lines: 140, headings: [] }), hidden: read };
  const gaps = gapStore([source], read, readers, new AbortController().signal, () => undefined);

  gaps.open(0, 1, 'below');

  const { blocks } = layout([source], new Set(), new Map(), documents(), undefined, 'split', gaps);

  const placeAt = (line: number, places?: Search['lines'][number]['places']) => {
    const own = places ? { places } : {};
    const found = { file: 0, kind: 'unchanged' as const, line, count: 1, ...own };

    return placeOf({ query: 'retry', lines: [found], row: 0, nth: 0 }, blocks, 'split');
  };

  const besideGap = [
    [1, 0],
    [1, 0],
  ] as const;

  expect(placeAt(135, besideGap)).toMatchObject({ block: { page: 1, rows: 10 }, row: 0 });
  expect(placeAt(114)).toBeUndefined();
  expect(placeAt(118)).toMatchObject({ block: { gap: 1, next: 115 }, row: 3 });
});

test('a closed file has no place for its matches', () => {
  const { blocks } = layout([file, file], new Set([1]), new Map(), documents());

  expect(placeOf(at(3), blocks, 'split')).toBeUndefined();
});

test('finds the block of a document that shows a line of its source', () => {
  const before = '# Guide\n\nFirst line\nsecond line\n\nOld end\n';
  const patch = '@@ -3,4 +3,4 @@\n First line\n second line\n \n-Old end\n+New end\n';
  const rows = compareDocuments(reconstruct(before, [patch]));
  const loaded = documents();

  loaded.rendered.add(1);
  loaded.loaded.set(1, { rows, visible: rows, expanded: new Set(), passages: new Map() });

  const { blocks } = layout([file, file], new Set(), new Map(), loaded);

  const textAt = (line: number, kind: 'added' | 'removed' = 'added') =>
    placeOf(at(line, kind), blocks, 'split')
      ?.block.row?.parts.map(({ text }) => text)
      .join('');

  expect(textAt(4)).toContain('second line');
  expect(textAt(6)).toContain('New');
  expect(textAt(6, 'removed')).toContain('Old');
  // Nothing shows a line this far down, so take what is above it.
  expect(textAt(9)).toContain('New');
});

test('the line that opens a block of code goes to that block', () => {
  const before = '# Guide\n\n```typescript\nconst a = 1;\n```\n\nOld end\n';
  const patch = '@@ -7 +7 @@\n-Old end\n+New end\n';
  const rows = compareDocuments(reconstruct(before, [patch]));
  const loaded = documents();

  loaded.rendered.add(1);
  loaded.loaded.set(1, { rows, visible: rows, expanded: new Set(), passages: new Map() });

  const { blocks } = layout([file, file], new Set(), new Map(), loaded);
  const place = placeOf(at(3), blocks, 'split');

  const shown = place?.block.row?.parts.map(({ text }) => text).join('');

  expect(shown).toContain('const a');
});

const found = (line: number, count: number, kind: 'added' | 'removed' = 'added') => ({
  file: 0,
  line,
  count,
  kind,
});

describe('a line that is cut', () => {
  /** The part of the page that a long line moves in. */
  const pane = {
    scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0, right: 800 }),
    querySelector: () => null,
  };

  class FakeText {
    readonly data: string;
    readonly parentElement = { closest: () => pane };

    constructor(data: string) {
      this.data = data;
    }

    get length() {
      return this.data.length;
    }
  }

  class FakeRange {
    startContainer: unknown;
    startOffset = 0;
    endContainer: unknown;
    endOffset = 0;

    constructor(init: Partial<FakeRange> = {}) {
      Object.assign(this, init);
    }

    setStart(node: unknown, offset: number) {
      Object.assign(this, { startContainer: node, startOffset: offset });
    }

    setEnd(node: unknown, offset: number) {
      Object.assign(this, { endContainer: node, endOffset: offset });
    }

    selectNode(node: unknown) {
      Object.assign(this, { startContainer: node, endContainer: node });
    }

    getBoundingClientRect() {
      return { left: 2000, right: 2040 };
    }
  }

  const highlights = new Map<string, Set<FakeRange>>();

  beforeEach(() => {
    vi.stubGlobal('CSS', { highlights });
    vi.stubGlobal('Highlight', Set);
    vi.stubGlobal('StaticRange', FakeRange);
    vi.stubGlobal('Text', FakeText);
    vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });

    vi.stubGlobal('document', {
      createRange: () => new FakeRange(),
      createTreeWalker: ({ textContent }: Element) => {
        const nodes = [new FakeText(textContent)];

        const walker = {
          currentNode: nodes[0],
          nextNode() {
            const next = nodes.shift();

            walker.currentNode = next;

            return next;
          },
        };

        return walker;
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    highlights.clear();
  });

  interface CodeLine {
    readonly line: number;
    readonly text: string;
    readonly kind?: 'removed';
    readonly isCut?: boolean;
  }

  /** Draws lines as the renderer does, with a button at the end of each one that is cut. */
  const drawnPage = () => {
    let lines: HTMLElement[] = [];
    let buttons: HTMLElement[] = [];

    const shadowRoot = {
      querySelectorAll: (selector: string) => (selector === '[data-expand-line]' ? buttons : lines),
    };

    const { blocks } = layout([file], new Set(), new Map(), documents(), undefined, 'unified');
    const block = blocks.find(({ page }) => page === 2);

    if (!block) {
      throw new Error('The page has no block');
    }

    const element = { dataset: {}, querySelector: () => ({ shadowRoot }) };

    return {
      // SAFETY: matchMarks only accesses the members above.
      item: { element: element as unknown as HTMLElement, block },
      draw: (shown: readonly CodeLine[]) => {
        lines = [];
        buttons = [];

        for (const { line, text, kind, isCut = false } of shown) {
          const lineType = kind === 'removed' ? 'change-deletion' : 'change-addition';
          const number = kind === 'removed' ? 'deletionLineNumber' : 'additionLineNumber';
          const button = { dataset: { [number]: String(line) }, closest: () => row };

          const row = {
            dataset: { line: String(line), lineType },
            textContent: text,
            contains: (other: unknown) => other === button,
          };

          lines.push(row as unknown as HTMLElement);

          if (isCut) {
            buttons.push(button as unknown as HTMLElement);
          }
        }

        return buttons;
      },
    };
  };

  const marked = (name: string) =>
    Array.from(highlights.get(name) ?? [], ({ startContainer, startOffset, endOffset }) =>
      startContainer instanceof FakeText
        ? startContainer.data.slice(startOffset, endOffset)
        : undefined,
    );

  const cutLines: readonly CodeLine[] = [
    { line: 1, text: 'retry(', isCut: true },
    { line: 1, text: 'const a', isCut: true, kind: 'removed' },
    { line: 2, text: 'const b', isCut: true },
    { line: 3, text: 'retry()', isCut: true },
    { line: 4, text: 'retry()' },
  ];

  const search = {
    query: 'retry',
    lines: [found(1, 3), found(1, 1, 'removed'), found(3, 1), found(4, 1)],
    row: 0,
    nth: 1,
  };

  test('marks its button when a match is behind it', () => {
    const marks = matchMarks(() => []);
    const { item, draw } = drawnPage();
    const buttons = draw(cutLines);

    marks.set(search);
    marks.show(item);

    expect(buttons.map(({ dataset }) => dataset.match)).toEqual([
      'current',
      'match',
      undefined,
      undefined,
    ]);

    expect(marks.rangeIn(item.element)?.startContainer).toBe(buttons[0]);
    expect(marked('match')).toEqual(['retry', 'retry', 'retry']);
    expect(marked('current-match')).toEqual([]);

    marks.set({ ...search, nth: 0 });
    marks.show(item);
    expect(buttons[0]?.dataset.match).toBe('match');
    expect(marked('current-match')).toEqual(['retry']);

    marks.set({ ...search, row: 1, nth: 0 });
    marks.show(item);
    expect(buttons[0]?.dataset.match).toBe('match');
    expect(buttons[1]?.dataset.match).toBe('current');

    marks.set(undefined);
    expect(buttons.filter(({ dataset }) => dataset.match !== undefined)).toEqual([]);
  });

  test('moves to the match once the rest of the line is drawn', () => {
    const marks = matchMarks(() => []);
    const { item, draw } = drawnPage();

    draw(cutLines);
    marks.set(search);
    marks.show(item);
    expect(pane.scrollLeft).toBe(0);

    draw([{ line: 1, text: 'retry(retry, retry)' }]);
    marks.show(item);
    expect(marked('current-match')).toEqual(['retry']);
    expect(pane.scrollLeft).toBe(1760);
  });
});
