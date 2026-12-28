import type { Side } from '../layout/place.ts';

/** Where the pointer is, and what is there. */
export type Pointed = Pick<MouseEvent, 'clientX' | 'clientY' | 'target' | 'composedPath'>;

export interface Point {
  page: number;
  line: number;
  offset: number;
}

/** Code of one version, from one point to another. The last offset can be past the end of its line. */
export interface CodeRange {
  readonly side: Side;
  readonly first: Point;
  readonly last: Point;
}

export interface Line {
  readonly page: number;
  readonly line: number;
}

/** One version of a drawn line: where it is among the lines of that version. */
export interface LineCopy extends Line {
  readonly side: Side;
  /** Whether it is the one whose number was clicked. In one column both versions share a number. */
  readonly isClicked: boolean;
  readonly isLast: boolean;
}

/** From the start of one line to the end of another. */
export const wholeLines = (side: Side, first: Line, last: Line): CodeRange => ({
  side,
  first: { page: first.page, line: first.line, offset: 0 },
  last: { page: last.page, line: last.line, offset: Infinity },
});

// Page numbers do not rise down the screen when files are regrouped, so `pages` says which is first.
export const inOrder = (
  a: Point,
  b: Point,
  pages: readonly number[],
): readonly [first: Point, last: Point] => {
  const distance = pages.indexOf(a.page) - pages.indexOf(b.page);

  return (distance || a.line - b.line || a.offset - b.offset) <= 0 ? [a, b] : [b, a];
};

export const pagesBetween = (a: Point, b: Point, pages: readonly number[]): readonly number[] => {
  const [first, last] = inOrder(a, b, pages);

  return pages.slice(pages.indexOf(first.page), pages.indexOf(last.page) + 1);
};

/** The range that covers two ranges and what is between them. */
export const spanOf = (a: CodeRange, b: CodeRange, pages: readonly number[]): CodeRange => ({
  side: a.side,
  first: inOrder(a.first, b.first, pages)[0],
  last: inOrder(a.last, b.last, pages)[1],
});

/** Whether a line is above another one of the same version. */
export const isBefore = (a: Line, b: Line, pages: readonly number[]): boolean =>
  (pages.indexOf(a.page) - pages.indexOf(b.page) || a.line - b.line) < 0;

/** What is left of a range up to one line and from another one on. */
export const cut = (
  { side, first, last }: CodeRange,
  before: Line,
  after: Line,
  pages: readonly number[],
): CodeRange[] => {
  const parts = [
    { first, last: isBefore(before, last, pages) ? before : last },
    { first: isBefore(first, after, pages) ? after : first, last },
  ];

  return parts
    .filter((part) => !isBefore(part.last, part.first, pages))
    .map((part) => wholeLines(side, part.first, part.last));
};

const drawn = (side: Side, part: string) =>
  side === 'left'
    ? `[data-deletions] ${part}, [data-unified] ${part}:not([data-line-type="change-addition"])`
    : `[data-additions] ${part}, [data-unified] ${part}:not([data-line-type="change-deletion"])`;

/** The lines of one version on a drawn page, from the top down. */
export const linesOf = (root: ShadowRoot, side: Side): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(drawn(side, '[data-line]')));

const numbersOf = (root: ShadowRoot, side: Side) =>
  Array.from(root.querySelectorAll<HTMLElement>(drawn(side, '[data-column-number]')));

export const pageOf = (element: Element): number =>
  Number(element.closest<HTMLElement>('[data-page]')?.dataset.page);

export const sideOf = (row: HTMLElement): Side =>
  row.closest('[data-deletions]') || row.dataset.lineType === 'change-deletion' ? 'left' : 'right';

/** The cell of a line number under the pointer. */
export const numberCell = (event: Pick<Event, 'composedPath'>): HTMLElement | undefined =>
  event
    .composedPath()
    .find(
      (item): item is HTMLElement =>
        item instanceof HTMLElement && item.hasAttribute('data-column-number'),
    );

/** The cell under the pointer that has no line number, beside lines of only the other version. */
export const emptyCell = (event: Pick<Event, 'composedPath'>): HTMLElement | undefined =>
  event
    .composedPath()
    .find(
      (item): item is HTMLElement =>
        item instanceof HTMLElement && item.dataset.gutterBuffer === 'buffer',
    );

/** The line whose number is under the pointer. */
export const numberAt = (event: Event): CodeRange | undefined => {
  const cell = numberCell(event);
  const root = cell?.getRootNode();

  if (!cell || !(root instanceof ShadowRoot)) {
    return undefined;
  }

  const side = sideOf(cell);
  const line = { page: pageOf(root.host), line: numbersOf(root, side).indexOf(cell) };

  return wholeLines(side, line, line);
};

/** The versions that have the line of a number. Only an unchanged line is in both. */
export const lineCopies = (cell: HTMLElement): readonly LineCopy[] => {
  const root = cell.getRootNode();

  if (!(root instanceof ShadowRoot)) {
    return [];
  }

  const { lineIndex, lineType } = cell.dataset;
  const isChange = lineType?.startsWith('change-') === true;
  const page = pageOf(root.host);

  return (['left', 'right'] as const).flatMap((side) => {
    const cells = numbersOf(root, side);
    const isClicked = cells.includes(cell);

    // A changed line can share its row with another one of the other version.
    if (isChange && !isClicked) {
      return [];
    }

    const line = cells.findIndex((other) => other.dataset.lineIndex === lineIndex);

    return line === -1 ? [] : { side, page, line, isClicked, isLast: line === cells.length - 1 };
  });
};

/** The line of one version that is level with the pointer, or the last one above it. */
export const lineBeside = (event: Pointed, side: Side): CodeRange | undefined => {
  const root = event.composedPath().find((item) => item instanceof ShadowRoot);

  if (!root || !root.host.matches('diffs-container')) {
    return undefined;
  }

  const lines = linesOf(root, side);

  if (lines.length === 0) {
    return undefined;
  }

  const above = lines.findLastIndex((line) => line.getBoundingClientRect().top <= event.clientY);
  const line = { page: pageOf(root.host), line: Math.max(0, above) };

  return wholeLines(side, line, line);
};

/** The start of the line whose number is under the pointer, for a drag that leaves its code. */
export const lineStart = (event: Pointed, side: Side): Point | undefined => {
  const cell = numberCell(event) ?? emptyCell(event);
  const other = side === 'left' ? '[data-additions]' : '[data-deletions]';

  return cell?.closest(other) === null ? lineBeside(event, side)?.first : undefined;
};

/** Marks the lines of a drawn page that are in some ranges, with their numbers, and only those. */
export const markRanges = (
  host: Element,
  attribute: string,
  ranges: readonly CodeRange[],
  pages: readonly number[],
): void => {
  const root = host.shadowRoot;

  if (!root) {
    return;
  }

  const page = pageOf(host);
  const inside = new Set<Element>();

  for (const { side, first, last } of ranges) {
    if (!pagesBetween(first, last, pages).includes(page)) {
      continue;
    }

    const from = page === first.page ? first.line : 0;
    const to = page === last.page ? last.line + 1 : Infinity;

    for (const part of [linesOf(root, side), numbersOf(root, side)]) {
      part.slice(from, to).forEach((element) => inside.add(element));
    }
  }

  // A page keeps its marks while it is off screen.
  for (const element of root.querySelectorAll(`[${attribute}]`)) {
    element.toggleAttribute(attribute, inside.has(element));
  }

  for (const element of inside) {
    element.setAttribute(attribute, '');
  }
};

// An apostrophe belongs to a word in a short ending such as “don't”, but not in f'text'.
const runs =
  /[\p{L}\p{M}\p{N}_]+(?:['’]\p{L}{1,2}(?![\p{L}\p{M}\p{N}_'’]))?|[^\S\n]+|[^\p{L}\p{M}\p{N}_\s]+/gu;

/**
 * Where the word that holds a character starts and ends. Signs or spaces in a row count as one too.
 * Past the end of the line, it is the last one.
 */
export const wordAt = (text: string, character: number): readonly [number, number] => {
  const words = Array.from(
    text.matchAll(runs),
    ({ 0: run, index }) => [index, index + run.length] as const,
  );

  return words.find(([, end]) => character < end) ?? words.at(-1) ?? [0, 0];
};

/** Where the line that holds a place in a text starts and ends. */
export const lineAt = (text: string, place: number): readonly [number, number] => {
  const end = text.indexOf('\n', place);

  return [text.slice(0, place).lastIndexOf('\n') + 1, end === -1 ? text.length : end];
};

/** Where a character of a drawn line is among its texts. */
export const boundary = (
  row: HTMLElement,
  offset: number,
): { readonly text: Node; readonly remaining: number } | undefined => {
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let remaining = offset;

  while (walker.nextNode()) {
    const text = walker.currentNode;
    const size = text.textContent?.length ?? 0;

    if (remaining <= size) {
      return { text, remaining };
    }

    remaining -= size;
  }

  return undefined;
};
