import { holdsLine } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import { pagesIn } from './place.ts';
import type { Layout, PagedFile } from './place.ts';
import { isPicture } from './reviewLayout.ts';
import type { Block } from './reviewLayout.ts';

/** Where the reader stops on the way from change to change. */
export interface Stop {
  readonly block: Block;
  /** How many rows of code are above it in its block. */
  readonly row: number;
  /** Its line in the file, or 0 when the change has no lines. */
  line: number;
  /** Its line in the old version, when it starts with lines only removed. */
  removed?: number | undefined;
}

/** Whether a preview still has to load before its changes are known. */
export const isPending = ({ block }: Stop): boolean =>
  block.loading === true && !isPicture(block.file);

const lineOf = ({ row }: Block) => (row && !row.pictures ? row.start + 1 : 0);

const isChanged = ({ row }: Block) => !row || row.changed;

const isRemoval = ({ row }: Block) => row?.block === 'del';

/** Adds a part of a preview to the stops, unless it goes on with the change above it. */
const notePart = (stops: Stop[], block: Block, isMore: boolean) => {
  if (!isChanged(block)) {
    return;
  }

  if (!isMore) {
    const line = lineOf(block);

    stops.push({ block, row: 0, line, removed: line });
  }

  const last = stops.at(-1);

  if (last?.removed !== undefined && !isRemoval(block)) {
    last.line = lineOf(block);
    last.removed = undefined;
  }
};

export const stopsIn = (blocks: readonly Block[], layout: Layout): Stop[] => {
  const stops: Stop[] = [];
  let next = 0;
  let rowsAbove = 0;
  let changing = false;

  for (const block of blocks) {
    const listed = pagesIn(block.file, layout).stops ?? [];

    if (block.page < 0) {
      next = 0;
      rowsAbove = 0;
      changing = false;
    } else if (block.gap !== undefined) {
      continue;
    } else if (block.rows !== undefined) {
      rowsAbove += block.rows;

      for (let stop = listed[next]; stop && stop[0] < rowsAbove; stop = listed[next]) {
        stops.push({
          block,
          row: stop[0] - rowsAbove + block.rows,
          line: stop[1],
          removed: stop[2],
        });

        next++;
      }
    } else if (listed.length > 0) {
      notePart(stops, block, changing);
      changing = isChanged(block);
    }
  }

  return stops;
};

/** The place of the first stop that is not before a point, or the number of stops. */
export const firstStop = (stops: readonly Stop[], isBefore: (stop: Stop) => boolean): number => {
  let low = 0;
  let high = stops.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const stop = stops[middle];

    if (stop && isBefore(stop)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
};

/** Finds the same change in the stops of another layout, which can join it with the one above. */
export const stopIn = (file: PagedFile, line: number, layout: Layout): number =>
  pagesIn(file, layout).stops?.findLastIndex((stop) => stop[1] <= line) ?? 0;

/** The first row of a block that is not above a stop. */
export const rowFrom = (stop: Stop | undefined, { top }: Block): number => {
  if (!stop || top < stop.block.top) {
    return Infinity;
  }

  return top === stop.block.top ? stop.row : 0;
};

/**
 * The elements of a drawn page with their rows. Pierre numbers rows as `<in one column>,<in two>`,
 * counted from the start of the file as far as the page tells.
 */
const rowsOf = (root: ShadowRoot, selector: string, layout: Layout) => {
  const place = layout === 'unified' ? 0 : 1;

  const rows = Array.from(root.querySelectorAll<HTMLElement>(selector), (element) => ({
    element,
    index: Number(element.dataset.lineIndex?.split(',')[place]),
  }));

  const first = rows.reduce((least, { index }) => Math.min(least, index), Infinity);

  return rows.map(({ element, index }) => ({ element, row: index - first }));
};

/** Marks the changed lines of a drawn page between two rows, and only those. */
export const markLines = (root: ShadowRoot, layout: Layout, from: number, to: number): void => {
  for (const { element, row } of rowsOf(root, '[data-column-number]', layout)) {
    const changed = element.dataset.lineType?.startsWith('change-') === true;

    element.toggleAttribute('data-current', changed && row >= from && row < to);
  }
};

/** Finds the changes on a drawn page side by side that have their first line in the new version only. */
export const startsInNew = (root: ShadowRoot, layout: Layout): ((row: number) => boolean) => {
  // A file that is all new or all gone has one column in either layout.
  if (layout !== 'split' || !root.querySelector('[data-deletions]')) {
    return () => false;
  }

  const removed = rowsOf(root, '[data-column-number]', layout).filter(
    ({ element }) => element.dataset.lineType === 'change-deletion',
  );

  const rows = new Set(removed.map(({ row }) => row));

  return (row) => !rows.has(row);
};

export const showViewedLines = (root: ShadowRoot, viewed: Lines): void => {
  for (const element of root.querySelectorAll<HTMLElement>('[data-line-type^="change-"]')) {
    const removed = element.dataset.lineType === 'change-deletion';
    const number = Number(element.dataset.columnNumber ?? element.dataset.line);

    const ranges = removed ? viewed.old : viewed.new;

    element.toggleAttribute('data-viewed', holdsLine(ranges, number));
  }
};

/** Where a row of a drawn page is in the window, or undefined when the page lacks it. */
export const rowTop = (root: ShadowRoot, layout: Layout, row: number): number | undefined =>
  rowsOf(root, '[data-line]', layout)
    .find((line) => line.row === row)
    ?.element.getBoundingClientRect().top;
