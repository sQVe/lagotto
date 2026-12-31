import type { Side } from './place.ts';
import { rowsOf } from './stops.ts';

export interface Extent {
  readonly top: number;
  readonly bottom: number;
}

type Column = ReturnType<typeof rowsOf>;

/** The rows of a page whose two columns each have only their own lines, at heights of their own. */
export interface ConnectedRows {
  readonly left: Column;
  readonly right: Column;
  /**
   * From where the change in a row goes on to where it ends so far, in both columns. A column that has
   * none of its lines does not count, because its place there can be far from them. An unchanged row
   * has only its own lines.
   */
  readonly extentOf: (row: number) => Extent | undefined;
  /** The line in a row, the new one if there are two and no version is asked for. */
  readonly lineIn: (row: number, side?: Side) => HTMLElement | undefined;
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
      const isIn = (line: Column[number] | undefined) =>
        line?.row === row || line?.element.dataset.lineType?.startsWith('change-') === true;

      const columns = [left, right];
      const below = columns.map((column) => column.find((line) => line.row >= row));
      const above = columns.map((column) => column.findLast((line) => line.row <= row));
      const tops = below.filter(isIn).flatMap((line) => boxOf(line)?.top ?? []);
      const bottoms = above.filter(isIn).flatMap((line) => boxOf(line)?.bottom ?? []);

      return tops.length === 0 || bottoms.length === 0
        ? undefined
        : { top: Math.min(...tops), bottom: Math.max(...bottoms) };
    },
    lineIn(row, side): HTMLElement | undefined {
      const own = (column: Column) => column.find((line) => line.row === row)?.element;

      return side === 'left' ? (own(left) ?? own(right)) : (own(right) ?? own(left));
    },
  };
};

/** The row of a drawn line or line number. */
export const rowOf = (element: HTMLElement): number | undefined => {
  const root = element.getRootNode();

  return root instanceof ShadowRoot
    ? rowsOf(root, '[data-line], [data-column-number]', 'split').find(
        (line) => line.element === element,
      )?.row
    : undefined;
};

/** The row of the line or the line number under the pointer. */
export const pointedRow = (event: Pick<Event, 'composedPath'>): number | undefined => {
  const element = event
    .composedPath()
    .find(
      (item): item is HTMLElement =>
        item instanceof HTMLElement && item.dataset.lineIndex !== undefined,
    );

  return element && rowOf(element);
};
