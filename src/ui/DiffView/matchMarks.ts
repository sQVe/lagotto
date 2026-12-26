import { textPattern } from '../../core/textPattern.ts';
import { lineHeightOf } from '../../kit/style/rowHeights.ts';
import { pagesIn } from './layout/place.ts';
import type { Layout } from './layout/place.ts';
import { isDrawn, isGap } from './layout/reviewLayout.ts';
import type { Block, Documents } from './layout/reviewLayout.ts';
import { oldSpan, newSpan } from './layout/rowLines.ts';
import type { Row } from './prose/markdown.ts';
import { linesOf } from './selection/codeRange.ts';

type Place = readonly [page: number, row: number];

interface FoundLine {
  readonly file: number;
  readonly kind: 'added' | 'removed' | 'unchanged';
  /** Its number in the old version when it was removed, or else in the new one. */
  readonly line: number;
  /**
   * The page of the file that holds it and its row there, in two columns and in one. Hidden code
   * that the reader opened has pages of its own.
   */
  readonly places?: readonly [Place, Place];
  readonly count: number;
}

export interface Search {
  readonly query: string;
  readonly lines: readonly FoundLine[];
  /** The line that holds the current match, and which one of its matches that is. */
  readonly row: number;
  readonly nth: number;
}

interface Drawn {
  readonly element: HTMLElement;
  readonly block: Block;
}

/** The parts of a match, one for each color or style it goes through. */
type Match = readonly StaticRange[];

interface Marks {
  readonly all: readonly Match[];
  readonly current?: Match | undefined;
  /** The buttons that draw the rest of a long line, when that holds matches. */
  readonly buttons?: readonly HTMLElement[];
  /** The one of them that the current match is behind. */
  readonly behind?: HTMLElement | undefined;
  /** Says that the whole block is marked, and whether it holds the current match. */
  readonly whole?: 'match' | 'current';
}

export interface MatchMarks {
  readonly set: (next: Search | undefined) => void;
  readonly show: (drawn: Drawn) => void;
  readonly drop: (element: HTMLElement) => void;
  /** The current match, if it is drawn as text here, or the button that it is behind. */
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

const spanOf = (row: Row, found: FoundLine) =>
  sideOf(found) === 'left' ? oldSpan(row) : newSpan(row);

/**
 * Finds the row of a document that stands for a line of its source. A picture stands for all of it.
 * A line that no row shows goes to the row it opens, such as a block of code, or to the one above.
 */
const rowFor = (rows: readonly Row[], found: FoundLine): Row | undefined => {
  const { line } = found;

  const spans = rows.flatMap((row) => {
    const span = spanOf(row, found);

    return span ? [{ row, start: span.start, end: span.end }] : [];
  });

  const [holding] = spans
    .filter(({ start, end }) => start < line && line <= end)
    .toSorted((a, b) => a.end - a.start - (b.end - b.start));

  const picture = rows.find((row) => row.pictures);
  const opened = spans.find(({ start }) => start === line);
  const above = spans.findLast(({ start }) => start < line);

  return picture ?? (holding ?? opened ?? above)?.row ?? rows[0];
};

const count = (lines: readonly FoundLine[]) => lines.reduce((total, line) => total + line.count, 0);

/** Which of the matches in some lines the current one is. */
const placeIn = (held: readonly FoundLine[], { lines, row, nth }: Omit<Search, 'query'>) => {
  const found = lines[row];
  const line = found ? held.indexOf(found) : -1;

  return line === -1 ? undefined : count(held.slice(0, line)) + nth;
};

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
const findIn = (element: Element, pattern: RegExp, without?: 'ins' | 'del'): Match[] => {
  // Most lines hold no match, and this is a lot faster than reading their parts.
  if (element.textContent.search(pattern) === -1 && without === undefined) {
    return [];
  }

  const nodes = textIn(element, without);
  const text = nodes.map(({ data }) => data).join('');
  const matches: Match[] = [];
  let place = 0;
  let above = 0;

  for (const { index, 0: found } of text.matchAll(pattern)) {
    const end = index + found.length;
    const parts: StaticRange[] = [];

    if (matches.length === most) {
      break;
    }

    for (let node = nodes[place]; node && above < end; node = nodes[place]) {
      const startOffset = Math.max(0, index - above);
      const endOffset = Math.min(node.length, end - above);

      // A live range would collapse when the element moves in the page.
      if (startOffset < endOffset) {
        parts.push(
          new StaticRange({ startContainer: node, startOffset, endContainer: node, endOffset }),
        );
      }

      // The next match can start in the same node.
      if (above + node.length > end) {
        break;
      }

      above += node.length;
      place++;
    }

    matches.push(parts);
  }

  return matches;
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

  // A row of hidden lines names the page beside it, but holds no match.
  const own = blocks.filter(
    (block) => block.index === found.file && block.page >= 0 && !isGap(block),
  );

  const [first] = own;

  if (first?.rows === undefined) {
    const rows = own.flatMap(({ row: shown }) => shown ?? []);
    const holding = rowFor(rows, found);
    const block = own.find((other) => other.row === holding);

    return block && { block, row: 0 };
  }

  if (!found.places) {
    const block = own.find(({ next = Infinity, rows = 0 }) => {
      const below = found.line - next;

      return below >= 0 && below < rows;
    });

    return block && { block, row: found.line - (block.next ?? found.line) };
  }

  const [part, below] = found.places[layout === 'unified' ? 1 : 0];
  const block = own.find(({ file, page }) => page === pagesIn(file, layout).first + part);

  return block && { block, row: below };
};

/** How many matches a line holds, also in the part that is not drawn. Its button has both numbers. */
const countIn = (listed: readonly FoundLine[], { dataset }: HTMLElement, button: HTMLElement) => {
  const { additionLineNumber, deletionLineNumber } = button.dataset;
  const isRemoved = dataset.lineType === 'change-deletion';
  const number = isRemoved ? deletionLineNumber : additionLineNumber;

  const held = listed.find(
    ({ kind, line }) => line === Number(number) && (kind === 'removed') === isRemoved,
  );

  return held?.count ?? 0;
};

const rangeOf = ({ current, behind }: Marks): Range | undefined => {
  const first = current?.[0];
  const last = current?.at(-1);
  const range = document.createRange();

  if (first && last) {
    range.setStart(first.startContainer, first.startOffset);
    range.setEnd(last.endContainer, last.endOffset);
  } else if (behind) {
    range.selectNode(behind);
  } else {
    return undefined;
  }

  return range;
};

export const matchMarks = (
  { loaded }: Pick<Documents, 'loaded'>,
  /** The button in front of the current match was pressed, and the match is drawn now. */
  uncovered: (index: number) => void,
): MatchMarks => {
  const rowsIn = (index: number) => loaded.get(index)?.visible ?? [];
  let search: Search | undefined;
  let byFile = new Map<number, FoundLine[]>();
  let byRow = new WeakMap<readonly Row[], Map<Row | undefined, FoundLine[]>>();
  const shown = new Map<HTMLElement, Marks>();

  const inCode = ({ query, lines, row, nth }: Search, root: ShadowRoot, index: number): Marks => {
    const pattern = textPattern(query);
    const found = lines[row];
    const own = found?.file === index ? linesOf(root, sideOf(found)) : [];
    const isRemoved = found?.kind === 'removed';

    // In one column, the unchanged lines above a removed one only have their new numbers.
    const line = own.find(
      ({ dataset }) =>
        Number(dataset.line) === found?.line &&
        (dataset.lineType === 'change-deletion') === isRemoved,
    );

    const elements = Array.from(root.querySelectorAll('[data-line]'));
    const drawn = new Map(elements.map((element) => [element, findIn(element, pattern)]));
    const listed = byFile.get(index) ?? [];

    const buttons = Array.from(root.querySelectorAll<HTMLElement>('[data-expand-line]')).filter(
      (button) => {
        const element = button.closest<HTMLElement>('[data-line]');

        return (
          element !== null && countIn(listed, element, button) > (drawn.get(element)?.length ?? 0)
        );
      },
    );

    const current = line && drawn.get(line)?.[nth];
    const behind = current ? undefined : buttons.find((button) => line?.contains(button) === true);

    return { all: Array.from(drawn.values()).flat(), current, buttons, behind };
  };

  const linesByRow = (rows: readonly Row[], listed: readonly FoundLine[]) => {
    const drawn = rows.filter(isDrawn);
    const known = byRow.get(rows) ?? Map.groupBy(listed, (found) => rowFor(drawn, found));

    byRow.set(rows, known);

    return known;
  };

  /** Marks the whole block when what it shows differs from the source that was searched. */
  const inProse = (
    { query, ...at }: Search,
    { element, block }: Drawn,
    listed: readonly FoundLine[],
  ): Marks => {
    const own = linesByRow(rowsIn(block.index), listed).get(block.row) ?? [];
    const pattern = textPattern(query);
    const text = element.querySelector('.prose');
    const all: Match[] = [];
    let current: Match | undefined;
    let whole: Marks['whole'];

    for (const side of ['left', 'right'] as const) {
      const held = own.filter((found) => sideOf(found) === side);
      const other = side === 'left' ? 'ins' : 'del';
      const ranges = text ? findIn(text, pattern, other) : [];
      const place = placeIn(held, at);

      if (ranges.length === count(held)) {
        all.push(...ranges);
        current ??= place === undefined ? undefined : ranges[place];
      } else if (held.length > 0) {
        whole = place === undefined ? (whole ?? 'match') : 'current';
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
    marks?.all.flat().forEach((range) => CSS.highlights.get(names.all)?.delete(range));
    marks?.current?.forEach((range) => CSS.highlights.get(names.current)?.delete(range));

    marks?.buttons?.forEach((button) => {
      delete button.dataset.match;
    });
  };

  return {
    set: (next) => {
      Array.from(shown.keys()).forEach(drop);

      if (next?.lines !== search?.lines) {
        byRow = new WeakMap();
      }

      search = next;
      byFile = Map.groupBy(next?.lines ?? [], ({ file }) => file);

      if (!next) {
        return;
      }

      // Two versions of the review can be drawn at once, and both mark their own matches.
      const missing = (['all', 'current'] as const).filter(
        (name) => !CSS.highlights.has(names[name]),
      );

      for (const name of missing) {
        const highlight = new Highlight();

        highlight.priority = priorities[name];
        CSS.highlights.set(names[name], highlight);
      }
    },
    show: (drawn) => {
      const { element, block } = drawn;
      const wasBehind = shown.get(element)?.behind !== undefined;

      drop(element);

      if (!search) {
        return;
      }

      const marks = marksIn(search, drawn, byFile.get(block.index) ?? []);

      shown.set(element, marks);
      marks.all.flat().forEach((range) => CSS.highlights.get(names.all)?.add(range));
      marks.current?.forEach((range) => CSS.highlights.get(names.current)?.add(range));

      marks.buttons?.forEach((button) => {
        button.dataset.match = button === marks.behind ? 'current' : 'match';
      });

      if (marks.whole) {
        element.dataset.match = marks.whole;
      }

      if (wasBehind && marks.current) {
        // The page is still being drawn.
        queueMicrotask(() => {
          uncovered(block.index);
        });
      }
    },
    drop,
    rangeIn: (element) => {
      const marks = shown.get(element);

      return marks && rangeOf(marks);
    },
  };
};

/** How far below the top of an element the row of a match starts. */
export const depthIn = (range: Range, element: Element): number => {
  const text = range.getClientRects()[0] ?? range.getBoundingClientRect();
  const middle = (text.top + text.bottom) / 2;

  return middle - lineHeightOf(element) / 2 - element.getBoundingClientRect().top;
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
