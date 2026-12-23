import type { Place } from './place.ts';
import { linesOf } from './selection.ts';

/** A character of code to keep where it is while the pages around it are drawn anew. */
export interface HeldLine {
  readonly place: Place;
  /** The first character of the row, counted from the start of its line. */
  readonly offset: number;
  /** How far below the edge the row is, in pixels. */
  readonly top: number;
}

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
      return bounds.height > 0 ? bounds : line.getBoundingClientRect();
    }

    remaining -= size;
  }

  return line.getBoundingClientRect();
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

/** The first row of a drawn page that shows below the edge. */
export const lineBelow = (root: ShadowRoot, page: number, edge: number): HeldLine | undefined => {
  const lines = (['left', 'right'] as const).flatMap((side) =>
    linesOf(root, side).map((element, line) => {
      const { top, bottom } = element.getBoundingClientRect();

      return { element, place: { page, side, line }, top, bottom };
    }),
  );

  // Side by side, an old and a new line can share a row. Take the old one, which comes first in one
  // column.
  const below = lines
    .filter(({ bottom }) => bottom >= edge + 1)
    .toSorted((a, b) => Math.round(a.top - b.top));

  for (const { element, place } of below) {
    // Beside a longer version, a line can have room below its text.
    const offset = offsetBelow(element, edge);

    if (offset !== undefined) {
      return { place, offset, top: boundsAt(element, offset).top - edge };
    }
  }

  const last = lines.at(-1);

  return last && { place: last.place, offset: 0, top: boundsAt(last.element, 0).top - edge };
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
