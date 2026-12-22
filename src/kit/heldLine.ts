import type { Place } from './place.ts';
import { linesOf } from './selection.ts';

/** A line of code to keep where it is while the pages around it are drawn anew. */
export interface HeldLine {
  readonly place: Place;
  /** How far below the edge the line is, in pixels. */
  readonly top: number;
}

/** The first line of a drawn page that shows below the edge. */
export const lineBelow = (root: ShadowRoot, page: number, edge: number): HeldLine | undefined => {
  const lines = (['left', 'right'] as const).flatMap((side) =>
    linesOf(root, side).map((element, line) => {
      const { top, bottom } = element.getBoundingClientRect();

      return { place: { page, side, line }, top: top - edge, bottom: bottom - edge };
    }),
  );

  // Side by side, an old and a new line can share a row. Take the old one, which comes first in one
  // column.
  const [first = lines.at(-1)] = lines
    .filter(({ bottom }) => bottom >= 1)
    .toSorted((a, b) => Math.round(a.top - b.top));

  return first && { place: first.place, top: first.top };
};

/** How far a held line has moved, or undefined while it is not drawn. */
export const movedBy = (
  root: ShadowRoot,
  { place, top }: HeldLine,
  edge: number,
): number | undefined => {
  const element = linesOf(root, place.side)[place.line];

  return element && element.getBoundingClientRect().top - edge - top;
};
