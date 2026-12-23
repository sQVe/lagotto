import { textPattern } from '../textPattern.ts';
import type { Layout } from './place.ts';
import type { Block } from './reviewLayout.ts';
import { rowHeights } from './rowHeights.ts';
import { oldSpan, newSpan } from './rowLines.ts';
import { linesOf } from './selection.ts';

/** A line that holds the text searched for. */
interface FoundLine {
  readonly file: number;
  readonly kind: 'added' | 'removed' | 'unchanged';
  /** Its number in the old version when it was removed, or else in the new one. */
  readonly line: number;
  /** The row of the file it is drawn in, with two columns and with one. */
  readonly rows: readonly [number, number];
  readonly count: number;
}

/** What the reader searches for, and the match they are at. */
export interface Search {
  readonly query: string;
  readonly lines: readonly FoundLine[];
  /** The line that holds the current match, and which one of its matches that is. */
  readonly row: number;
  readonly nth: number;
}

/** Something drawn that can hold matches. */
interface Drawn {
  readonly element: HTMLElement;
  readonly block: Block;
}

interface Marks {
  readonly all: readonly StaticRange[];
  readonly current?: StaticRange | undefined;
  /** Says that the whole block is marked, and whether it holds the current match. */
  readonly whole?: 'match' | 'current';
}

export interface MatchMarks {
  readonly set: (next: Search | undefined) => void;
  /** Marks the matches in something that was just drawn. */
  readonly show: (drawn: Drawn) => void;
  readonly drop: (element: HTMLElement) => void;
  /** The current match, if it is drawn as text here. */
  readonly rangeIn: (element: HTMLElement) => Range | undefined;
}

/** The most matches to mark in one line, which can be a whole minified file. */
const most = 1000;

const names = { all: 'match', current: 'current-match' };

// What the reader selects goes on top of both.
const priorities = { all: -2, current: -1 };

/** How much of a pane stays free before a match that it is panned to. */
const room = 0.3;

const sideOf = ({ kind }: FoundLine) => (kind === 'removed' ? 'left' : 'right');

const spanOf = ({ row }: Block, side: 'left' | 'right') =>
  row && (side === 'left' ? oldSpan(row) : newSpan(row));

/** Whether a block of a document shows a line. A picture stands for all of its source. */
const holds = (block: Block, found: FoundLine) => {
  if (block.row?.pictures) {
    return true;
  }

  const span = spanOf(block, sideOf(found));

  return span !== undefined && span.start < found.line && found.line <= span.end;
};

const count = (lines: readonly FoundLine[]) => lines.reduce((total, line) => total + line.count, 0);

const textIn = (element: Element, without?: 'ins' | 'del'): readonly Text[] => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const isOther = without !== undefined && node.parentElement?.closest(without) != null;

    if (node instanceof Text && !isOther) {
      nodes.push(node);
    }
  }

  return nodes;
};

/** Finds the text in an element, also where it goes on from one color or style to the next. */
const findIn = (element: Element, pattern: RegExp, without?: 'ins' | 'del'): StaticRange[] => {
  // Most lines hold no match, and this is a lot faster than reading their parts.
  if (element.textContent.search(pattern) === -1 && without === undefined) {
    return [];
  }

  const nodes = textIn(element, without);
  const text = nodes.map(({ data }) => data).join('');
  let place = 0;
  let above = 0;

  /** The node that holds a character. Only goes forward, because the matches do too. */
  const seek = (offset: number) => {
    let node = nodes[place];

    while (node && offset > above + node.length) {
      above += node.length;
      place++;
      node = nodes[place];
    }

    return node && { node, offset: offset - above };
  };

  const ranges: StaticRange[] = [];

  for (const { index, 0: found } of text.matchAll(pattern)) {
    // The first character says where a match starts, because an edge belongs to two nodes.
    const start = seek(index + 1);
    const end = seek(index + found.length);

    if (!start || !end || ranges.length === most) {
      break;
    }

    // A live range would collapse when the element moves in the page.
    ranges.push(
      new StaticRange({
        startContainer: start.node,
        startOffset: start.offset - 1,
        endContainer: end.node,
        endOffset: end.offset,
      }),
    );
  }

  return ranges;
};

/** Finds the block that holds the current match, and how many rows of code are above it there. */
export const placeOf = (
  { lines, row }: Search,
  blocks: readonly Block[],
  layout: Layout,
): { readonly block: Block; readonly row: number } | undefined => {
  const found = lines[row];

  if (!found) {
    return undefined;
  }

  const own = blocks.filter(({ index, page }) => index === found.file && page >= 0);
  const [first] = own;

  if (first?.rows === undefined) {
    const side = sideOf(found);
    const held = own.find((block) => holds(block, found));

    // A line that the document does not show comes after the last one above it that it does.
    const near = own.findLast((block) => (spanOf(block, side)?.start ?? Infinity) < found.line);
    const block = held ?? near ?? first;

    return block && { block, row: 0 };
  }

  let left = found.rows[layout === 'unified' ? 1 : 0];

  for (const block of own) {
    const rows = block.rows ?? 0;

    if (left < rows) {
      return { block, row: left };
    }

    left -= rows;
  }

  return undefined;
};

export const matchMarks = (): MatchMarks => {
  let search: Search | undefined;
  let byFile = new Map<number, FoundLine[]>();
  const shown = new Map<HTMLElement, Marks>();

  const inCode = ({ query, lines, row, nth }: Search, root: ShadowRoot, index: number): Marks => {
    const pattern = textPattern(query);
    const found = lines[row];
    const own = found?.file === index ? linesOf(root, sideOf(found)) : [];
    const line = own.find((element) => Number(element.dataset.line) === found?.line);
    let current: StaticRange | undefined;

    const all = Array.from(root.querySelectorAll('[data-line]')).flatMap((element) => {
      const ranges = findIn(element, pattern);

      if (element === line) {
        current = ranges[nth];
      }

      return ranges;
    });

    return { all, current };
  };

  /** Marks the whole block when what it shows differs from the source that was searched. */
  const inProse = (
    { query, lines, row, nth }: Search,
    { element, block }: Drawn,
    listed: readonly FoundLine[],
  ): Marks => {
    const pattern = textPattern(query);
    const text = element.querySelector('.prose');
    const at = lines[row];
    const all: StaticRange[] = [];
    let current: StaticRange | undefined;
    let whole: Marks['whole'];

    for (const side of ['left', 'right'] as const) {
      const held = listed.filter((found) => sideOf(found) === side && holds(block, found));
      const other = side === 'left' ? 'ins' : 'del';
      const ranges = text ? findIn(text, pattern, other) : [];
      const place = at ? held.indexOf(at) : -1;

      if (ranges.length === count(held)) {
        all.push(...ranges);
        current ??= place === -1 ? undefined : ranges[count(held.slice(0, place)) + nth];
      } else if (held.length > 0) {
        whole = place === -1 ? (whole ?? 'match') : 'current';
      }
    }

    return { all, current, ...(whole ? { whole } : {}) };
  };

  const marksIn = (wanted: Search, drawn: Drawn, listed: readonly FoundLine[]): Marks => {
    const { element, block } = drawn;
    const root = element.querySelector('diffs-container')?.shadowRoot;

    if (root) {
      return inCode(wanted, root, block.index);
    }

    return block.row ? inProse(wanted, drawn, listed) : { all: [] };
  };

  const drop = (element: HTMLElement) => {
    const marks = shown.get(element);

    shown.delete(element);
    delete element.dataset.match;
    marks?.all.forEach((range) => CSS.highlights.get(names.all)?.delete(range));

    if (marks?.current) {
      CSS.highlights.get(names.current)?.delete(marks.current);
    }
  };

  return {
    set: (next) => {
      Array.from(shown.keys()).forEach(drop);
      search = next;
      byFile = Map.groupBy(next?.lines ?? [], ({ file }) => file);

      if (!next) {
        CSS.highlights.delete(names.all);
        CSS.highlights.delete(names.current);

        return;
      }

      for (const name of ['all', 'current'] as const) {
        const highlight = new Highlight();

        highlight.priority = priorities[name];
        CSS.highlights.set(names[name], highlight);
      }
    },
    show: (drawn) => {
      const { element, block } = drawn;

      drop(element);

      if (!search) {
        return;
      }

      const marks = marksIn(search, drawn, byFile.get(block.index) ?? []);

      shown.set(element, marks);
      marks.all.forEach((range) => CSS.highlights.get(names.all)?.add(range));

      if (marks.current) {
        CSS.highlights.get(names.current)?.add(marks.current);
      }

      if (marks.whole) {
        element.dataset.match = marks.whole;
      }
    },
    drop,
    rangeIn: (element) => {
      const current = shown.get(element)?.current;

      if (!current) {
        return undefined;
      }

      const range = document.createRange();

      range.setStart(current.startContainer, current.startOffset);
      range.setEnd(current.endContainer, current.endOffset);

      return range;
    },
  };
};

/** How far below the top of an element the row of a match starts. */
export const depthIn = (range: Range, element: Element): number => {
  const text = range.getClientRects()[0] ?? range.getBoundingClientRect();
  const middle = (text.top + text.bottom) / 2;

  return middle - rowHeights.line / 2 - element.getBoundingClientRect().top;
};

/** Pans a long line until a match in it shows. */
export const panTo = (range: Range): void => {
  const place = range.startContainer.parentElement;
  const pane = place?.closest<HTMLElement>('code[data-code], .prose');

  if (!pane) {
    return;
  }

  const text = range.getBoundingClientRect();
  const { left, right } = pane.getBoundingClientRect();
  // The line numbers stay in place over the code.
  const start = pane.querySelector('[data-gutter]')?.getBoundingClientRect().right ?? left;
  const isShown = text.left >= start && text.right <= right;

  if (!isShown) {
    pane.scrollLeft += text.left - start - (right - start) * room;
  }
};
