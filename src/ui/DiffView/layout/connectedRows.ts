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
   * From where the change in a row goes on to where it ends so far, in both columns. A change goes
   * from its own row in `starts` to the next one, and its unchanged lines do not count, because they
   * can be far from the changed ones. An unchanged row has only its own lines.
   */
  readonly extentOf: (row: number, starts: readonly number[]) => Extent | undefined;
  /** Where the change in a row ends so far, in both columns, with the comments below its lines. */
  readonly noteEndOf: (row: number, starts: readonly number[]) => number | undefined;
  /** The line in a row, the new one if there are two and no version is asked for. */
  readonly lineIn: (row: number, side?: Side) => HTMLElement | undefined;
}

const isOld = ({ element }: Column[number]) => element.closest('[data-deletions]') !== null;

const boxOf = (line: Column[number] | undefined) => line?.element.getBoundingClientRect();

const isChanged = ({ element }: Column[number]) =>
  element.dataset.lineType?.startsWith('change-') === true;

/** From the highest of some lines to the lowest of others. */
const around = (below: Column, above: Column): Extent | undefined => {
  const tops = below.flatMap((line) => boxOf(line)?.top ?? []);
  const bottoms = above.flatMap((line) => boxOf(line)?.bottom ?? []);

  return tops.length === 0 || bottoms.length === 0
    ? undefined
    : { top: Math.min(...tops), bottom: Math.max(...bottoms) };
};

/** Where a line ends, with the comment below it in its own column. */
const noteEnd = ({ element }: Column[number]) => {
  const next = element.nextElementSibling;
  const last = next?.matches('[data-line-annotation]') === true ? next : element;

  return last.getBoundingClientRect().bottom;
};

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

  /** The lines of the change in a row, or of the row itself when it is unchanged. */
  const linesWith = (row: number, starts: readonly number[]) => {
    const own = rows.filter((line) => line.row === row);

    if (own.length > 0 && !own.some(isChanged)) {
      return own;
    }

    const from = starts.findLast((start) => start <= row) ?? 0;
    const next = starts.find((start) => start > row) ?? Infinity;

    return rows.filter((line) => line.row >= from && line.row < next && isChanged(line));
  };

  return {
    left,
    right,
    extentOf(row, starts): Extent | undefined {
      const lines = linesWith(row, starts);

      return around(
        lines.filter((line) => line.row >= row),
        lines.filter((line) => line.row <= row),
      );
    },
    noteEndOf(row, starts): number | undefined {
      const ends = linesWith(row, starts).flatMap((line) =>
        line.row <= row ? [noteEnd(line)] : [],
      );

      return ends.length > 0 ? Math.max(...ends) : undefined;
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
