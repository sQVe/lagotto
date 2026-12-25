/** A row of the tree from top to bottom, as the reader sees it. */
export interface DropRow {
  readonly path: string;
  /** The list that it is in. */
  readonly section: string;
  readonly isHeading: boolean;
}

export interface DropTarget {
  readonly section: string;
  /** Between which files it lands, counted without the dragged one. Only a sorted list has places. */
  readonly slot?: number;
}

export interface Dragged {
  readonly rows: readonly DropRow[];
  /** The row in hand, unless several files move. */
  readonly gone: number | undefined;
  /** The list that the reader sorts by hand. */
  readonly sorted: string;
}

const half = 0.5;
/** How far below the last file of the sorted list still counts as its end. */
const slip = 0.25;

/** The first row of the list after a heading, and how many rows it has without the dragged one. */
const extentOf = ({ rows, gone }: Dragged, section: string) => {
  const heading = rows.findIndex((row) => row.isHeading && row.section === section);
  const inside = rows.filter((row, place) => row.section === section && place !== gone);

  return { heading, count: inside.length - (heading === -1 ? 0 : 1) };
};

/** The place of the dragged file in the sorted list, if it came from there. */
export const ownSlot = (dragged: Dragged): number | undefined => {
  const { rows, gone, sorted } = dragged;

  return gone !== undefined && rows[gone]?.section === sorted
    ? gone - extentOf(dragged, sorted).heading - 1
    : undefined;
};

/** By how many rows a row makes room, while a place is open in the sorted list. */
export const shiftOf = (dragged: Dragged, open: number | undefined, place: number): number => {
  if (open === undefined) {
    return 0;
  }

  const { gone, sorted } = dragged;
  const closed = gone !== undefined && gone < place ? 1 : 0;
  const opened = extentOf(dragged, sorted).heading + 1 + open;

  return (place - closed >= opened ? 1 : 0) - closed;
};

/** Where a file lands, from how many rows from the top it hangs. Nothing is there without lists. */
export const findTarget = (
  dragged: Dragged,
  top: number,
  open: number | undefined,
): DropTarget | undefined => {
  const { rows, sorted } = dragged;
  const center = top + half;
  const { heading, count } = extentOf(dragged, sorted);

  if (heading !== -1) {
    const first = heading + 1;
    // The open place belongs to the list, so a file has to go past it to leave.
    const end = first + count + (open === undefined ? slip : 1);

    if (center < end) {
      const slot = Math.max(0, Math.min(count, Math.round(top - first)));

      return { section: sorted, slot };
    }
  }

  const headings = rows.flatMap(({ isHeading, section }, place) =>
    isHeading && section !== sorted ? [{ section, at: place + shiftOf(dragged, open, place) }] : [],
  );

  const found = headings.findLast(({ at }) => at <= center) ?? headings[0];

  return found && { section: found.section };
};

/** The file that the dragged one goes before, or nothing at the end of the list. */
export const fileAfter = (
  { rows, gone, sorted }: Dragged,
  { slot = 0 }: DropTarget,
): string | undefined => {
  const files = rows.filter(
    (row, place) => row.section === sorted && !row.isHeading && place !== gone,
  );

  return files[slot]?.path;
};
