import type { Extent } from '../layout/connectedRows.ts';

/** Where the space between the columns starts and ends, and how wide the page is. */
export interface Room {
  readonly start: number;
  readonly end: number;
  readonly width: number;
}

const namespace = 'http://www.w3.org/2000/svg';
/** How far a curve goes on straight at either end, as a part of the space between the columns. */
const straight = 0.3;

export const svg = (name: string, attributes: Readonly<Record<string, string>>): SVGElement => {
  const element = document.createElementNS(namespace, name);

  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }

  return element;
};

/** The two curves between the columns: down along the tops, and back along the bottoms. */
export const curvesOf = (
  old: Extent,
  next: Extent,
  { start, end }: Room,
): { readonly down: string; readonly back: string } => {
  const bend = (end - start) * straight;

  return {
    down: `C${start + bend} ${old.top} ${end - bend} ${next.top} ${end} ${next.top}`,
    back: `C${end - bend} ${next.bottom} ${start + bend} ${old.bottom} ${start} ${old.bottom}`,
  };
};
