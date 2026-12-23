import type { Place } from './place.ts';
import { lineHeightOf } from './rowHeights.ts';
import { linesOf } from './selection.ts';

/** A character of code to keep where it is while the pages around it are drawn anew. */
export interface HeldLine {
  readonly place: Place;
  /** The first character of the row, counted from the start of its line. */
  readonly offset: number;
  /** How far below the edge the row is, in pixels. */
  readonly top: number;
}

/** The first row of a line, which can be taller to stay level with a longer version beside it. */
const firstRow = (line: HTMLElement): DOMRect => {
  const { left, top, width } = line.getBoundingClientRect();

  return new DOMRect(left, top, width, lineHeightOf(line));
};

/** Where a character of a line is drawn. */
const boundsAt = (line: HTMLElement, offset: number): DOMRect => {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let remaining = offset;

  while (walker.nextNode()) {
    const text = walker.currentNode;
    const size = text.textContent?.length ?? 0;

    if (remaining < size) {
      const range = document.createRange();

      range.setStart(text, remaining);
      range.setEnd(text, remaining + 1);

      const bounds = range.getBoundingClientRect();

      // The line break of an empty line has no size.
      return bounds.height > 0 ? bounds : firstRow(line);
    }

    remaining -= size;
  }

  return firstRow(line);
};

/** The first character of a line that shows below the edge, or undefined when all are above it. */
const offsetBelow = (line: HTMLElement, edge: number): number | undefined => {
  let low = 0;
  let high = line.textContent.length;

  if (boundsAt(line, Math.max(0, high - 1)).bottom < edge + 1) {
    return undefined;
  }

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (boundsAt(line, middle).bottom < edge + 1) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
};

const lastLine = (root: ShadowRoot, page: number, edge: number): HeldLine | undefined => {
  for (const side of ['right', 'left'] as const) {
    const lines = linesOf(root, side);
    const last = lines.at(-1);

    if (last) {
      const place = { page, side, line: lines.length - 1 };

      return { place, offset: 0, top: boundsAt(last, 0).top - edge };
    }
  }

  return undefined;
};

/** The first line that ends below the edge. The lines of one side are in order from the top. */
const indexBelow = (lines: readonly HTMLElement[], edge: number): number => {
  let low = 0;
  let high = lines.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const bottom = lines[middle]?.getBoundingClientRect().bottom ?? 0;

    if (bottom < edge + 1) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
};

/** The first row of one side of a drawn page that shows below the edge. */
const rowBelow = (
  root: ShadowRoot,
  page: number,
  side: Place['side'],
  edge: number,
): HeldLine | undefined => {
  const lines = linesOf(root, side);

  for (let line = indexBelow(lines, edge); line < lines.length; line++) {
    const element = lines[line];

    // Beside a longer version, a line can have room below its text.
    const offset = element && offsetBelow(element, edge);

    if (element && offset !== undefined) {
      return { place: { page, side, line }, offset, top: boundsAt(element, offset).top - edge };
    }
  }

  return undefined;
};

/** The first row of a drawn page that shows below the edge, or its last line when none does. */
export const lineBelow = (root: ShadowRoot, page: number, edge: number): HeldLine | undefined => {
  const left = rowBelow(root, page, 'left', edge);
  const right = rowBelow(root, page, 'right', edge);

  if (left && right) {
    // Side by side, an old and a new line can share a row. Take the old one, which comes first in
    // one column.
    return Math.round(left.top - right.top) <= 0 ? left : right;
  }

  return left ?? right ?? lastLine(root, page, edge);
};

/** How far past an edge to scroll to put a held row back, or undefined while it is not drawn. */
export const distanceTo = (
  root: ShadowRoot,
  { place, offset, top }: HeldLine,
  edge: number,
): number | undefined => {
  const element = linesOf(root, place.side)[place.line];

  return element && boundsAt(element, offset).top - edge - top;
};
