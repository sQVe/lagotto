import { rowsOf } from './stops.ts';

export interface Extent {
  readonly top: number;
  readonly bottom: number;
}

type Column = ReturnType<typeof rowsOf>;

/**
 * The rows of a page whose two columns each have only their own lines. The lines of a row can be at
 * different heights there, so a row has the lines that are in it and the place for those that are not.
 */
export interface ConnectedRows {
  readonly left: Column;
  readonly right: Column;
  /** From the highest start of a row to its lowest end. Both only go down from row to row. */
  readonly extentOf: (row: number) => Extent | undefined;
  /** The line in a row, the new one if there are two. */
  readonly lineIn: (row: number) => HTMLElement | undefined;
}

const isOld = ({ element }: Column[number]) => element.closest('[data-deletions]') !== null;

const boxOf = (line: Column[number] | undefined) => line?.element.getBoundingClientRect();

/** Where the lines of one column from one row to another are, or would be when it has none there. */
export const extentIn = (column: Column, from: number, to: number): Extent | undefined => {
  const first = column.find(({ row }) => row >= from);
  const top = boxOf(first)?.top ?? boxOf(column.at(-1))?.bottom;

  if (top === undefined) {
    return undefined;
  }

  const last = first && first.row <= to ? column.findLast(({ row }) => row <= to) : undefined;

  return { top, bottom: boxOf(last)?.bottom ?? top };
};

export const connectedRows = (root: ShadowRoot, selector = '[data-line]'): ConnectedRows => {
  const rows = rowsOf(root, selector, 'split');
  const left = rows.filter(isOld);
  const right = rows.filter((line) => !isOld(line));

  return {
    left,
    right,
    extentOf(row): Extent | undefined {
      const extents = [left, right].flatMap((column) => extentIn(column, row, row) ?? []);

      return extents.length === 0
        ? undefined
        : {
            top: Math.min(...extents.map(({ top }) => top)),
            bottom: Math.max(...extents.map(({ bottom }) => bottom)),
          };
    },
    lineIn: (row) => [...right, ...left].find((line) => line.row === row)?.element,
  };
};

/** The row of the line or the line number under the pointer. */
export const pointedRow = (event: Pick<Event, 'composedPath'>): number | undefined => {
  const element = event
    .composedPath()
    .find((item) => item instanceof HTMLElement && item.dataset.lineIndex !== undefined);

  const root = element instanceof HTMLElement ? element.getRootNode() : undefined;

  return root instanceof ShadowRoot
    ? rowsOf(root, '[data-line], [data-column-number]', 'split').find(
        (line) => line.element === element,
      )?.row
    : undefined;
};
