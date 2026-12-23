import type { Side } from './place.ts';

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

interface Line {
  readonly page: number;
  readonly line: number;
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
export const numberCell = (event: Event): HTMLElement | undefined =>
  event
    .composedPath()
    .find(
      (item): item is HTMLElement =>
        item instanceof HTMLElement && item.hasAttribute('data-column-number'),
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

/** The line of one version that is level with the pointer, or the last one above it. */
export const lineBeside = (event: MouseEvent, side: Side): CodeRange | undefined => {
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
