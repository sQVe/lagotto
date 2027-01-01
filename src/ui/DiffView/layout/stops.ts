import { countLines, holdsLine, removeLines } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import type { Layout } from './place.ts';
import { isPicture } from './reviewLayout.ts';
import type { Block } from './reviewLayout.ts';
import { isToView } from './rowLines.ts';
import { stopParts } from './stopParts.ts';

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

interface Current {
  readonly from: number;
  readonly to: number;
  readonly commented: Lines['new'];
}

/** Whether a preview still has to load before its changes are known. */
export const isPending = ({ block }: Stop): boolean =>
  block.loading === true && !isPicture(block.file);

const lineOf = ({ row }: Block) => (row && !row.pictures ? row.start + 1 : 0);

/** Whether there can be something to view in all of a block. Code marks its own lines. */
export const holdsChange = ({ row }: Block): boolean => !row || isToView(row);

const isRemoval = ({ row }: Block) => row?.block === 'del';

/** Adds a part of a preview to the stops, unless it goes on with the change above it. */
const notePart = (stops: Stop[], block: Block, isMore: boolean) => {
  if (!holdsChange(block)) {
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

/** Whether the lines of a row in a preview are viewed. Nothing for a row that shows no lines. */
const isRowViewed = ({ row }: Block, viewed: Lines | undefined) => {
  const { lines } = row ?? {};

  return viewed && lines && countLines(lines) > 0
    ? countLines(removeLines(lines, viewed)) === 0
    : undefined;
};

/**
 * Where the reader stops in the blocks, from the top down. A change that is viewed in part has a stop
 * wherever viewed lines meet lines that are left.
 */
export const stopsIn = (
  blocks: readonly Block[],
  layout: Layout,
  parts: ReadonlyMap<number, Lines> = new Map(),
  listedIn = (file: Block['file'], viewed: Lines | undefined) => stopParts(file, layout, viewed),
): Stop[] => {
  const stops: Stop[] = [];
  let current: number | undefined;
  let next = 0;
  let rowsAbove = 0;
  let changing = false;
  let listed: ReturnType<typeof stopParts> = [];
  /** Whether the part of a preview above is viewed, once a row of it says so. */
  let wasViewed: boolean | undefined;

  const noteRow = (block: Block) => {
    const before = changing ? wasViewed : undefined;
    const isNow = isRowViewed(block, parts.get(block.index)) ?? before;
    const isTurn = before !== undefined && isNow !== before;

    notePart(stops, block, changing && !isTurn);
    changing = holdsChange(block);
    wasViewed = isNow;
  };

  for (const block of blocks) {
    if (block.index !== current) {
      current = block.index;
      next = 0;
      rowsAbove = 0;
      changing = false;
      listed = listedIn(block.file, parts.get(block.index));
    }

    if (block.page < 0 || block.gap !== undefined) {
      continue;
    }

    if (block.rows !== undefined) {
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
      noteRow(block);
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

/**
 * Finds the same change in the stops of another layout, which can join it with the one above. Parts
 * with only removed lines have the same line as the one below them. The old line tells those apart,
 * and without one it is the first of them.
 */
export const stopIn = (
  stops: readonly Pick<Stop, 'line' | 'removed'>[],
  { line, removed = 0 }: Pick<Stop, 'line' | 'removed'>,
): number => {
  const last = stops.findLast((stop) => stop.line <= line);

  if (!last) {
    return 0;
  }

  const first = stops.findIndex((stop) => stop.line === last.line);

  const own = stops.findLastIndex(
    (stop) => stop.line === last.line && (stop.removed ?? Infinity) <= removed,
  );

  return Math.max(first, own);
};

/** The first row of a block that is not above a stop. */
export const rowFrom = (stop: Stop | undefined, { top }: Block): number => {
  if (!stop || top < stop.block.top) {
    return Infinity;
  }

  return top === stop.block.top ? stop.row : 0;
};

const lineIndexOf = (element: HTMLElement, place: 0 | 1): number => {
  const value = element.dataset.lineIndex;

  if (value === undefined) {
    return Number.NaN;
  }

  const comma = value.indexOf(',');

  if (comma === -1) {
    return Number(value);
  }

  const part = place === 0 ? value.slice(0, comma) : value.slice(comma + 1);

  return Number(part);
};

/**
 * The elements of a drawn page with their rows. Pierre numbers rows as `<in one column>,<in two>`,
 * counted from the start of the file as far as the page tells.
 */
export const rowsOf = (
  root: ShadowRoot,
  selector: string,
  layout: Layout,
): readonly { readonly element: HTMLElement; readonly row: number }[] => {
  const place = layout === 'unified' ? 0 : 1;
  const elements = root.querySelectorAll<HTMLElement>(selector);
  const rows: { element: HTMLElement; index: number }[] = [];
  let first = Infinity;

  for (const element of elements) {
    const index = lineIndexOf(element, place);

    if (index < first) {
      first = index;
    }

    rows.push({ element, index });
  }

  return rows.map(({ element, index }) => ({ element, row: index - first }));
};

const newNumbers = ['[data-additions]', '[data-unified]']
  .map((column) => column + ' [data-column-number][data-line-type="context"]')
  .join(',');

/** The places of unchanged lines that comments are about, on both sides, with their new numbers. */
const commentedIn = (root: ShadowRoot, commented: Lines['new']): ReadonlyMap<string, number> => {
  const places = new Map<string, number>();

  if (commented.length === 0) {
    return places;
  }

  for (const element of root.querySelectorAll<HTMLElement>(newNumbers)) {
    const number = Number(element.dataset.columnNumber);

    if (holdsLine(commented, number)) {
      places.set(element.dataset.lineIndex ?? '', number);
    }
  }

  return places;
};

/** Marks what there is to view on a drawn page between two rows, and only that. */
export const markLines = (
  root: ShadowRoot,
  layout: Layout,
  { from, to, commented }: Current,
): void => {
  const places = commentedIn(root, commented);

  for (const { element, row } of rowsOf(root, '[data-column-number]', layout)) {
    const { lineType, lineIndex = '' } = element.dataset;
    const changed = lineType?.startsWith('change-') === true || places.has(lineIndex);
    const isCurrent = changed && row >= from && row < to;

    if (element.hasAttribute('data-current') !== isCurrent) {
      element.toggleAttribute('data-current', isCurrent);
    }
  }
};

const markViewed = (element: HTMLElement, isViewed: boolean) => {
  if (element.hasAttribute('data-viewed') !== isViewed) {
    element.toggleAttribute('data-viewed', isViewed);
  }
};

export const showViewedLines = (root: ShadowRoot, viewed: Lines, commented: Lines['new']): void => {
  for (const element of root.querySelectorAll<HTMLElement>('[data-line-type^="change-"]')) {
    const removed = element.dataset.lineType === 'change-deletion';
    const number = Number(element.dataset.columnNumber ?? element.dataset.line);
    const ranges = removed ? viewed.old : viewed.new;

    markViewed(element, holdsLine(ranges, number));
  }

  for (const [place, number] of commentedIn(root, commented)) {
    for (const element of root.querySelectorAll<HTMLElement>(`[data-line-index="${place}"]`)) {
      markViewed(element, holdsLine(viewed.new, number));
    }
  }
};

/** How far below a container top each requested row of a drawn page sits. */
export const rowDepths = (
  root: ShadowRoot,
  layout: Layout,
  targets: ReadonlySet<number>,
  containerTop: number,
): Map<number, number> => {
  const depths = new Map<number, number>();

  if (targets.size === 0) {
    return depths;
  }

  for (const { element, row } of rowsOf(root, '[data-line]', layout)) {
    if (targets.has(row) && !depths.has(row)) {
      depths.set(row, element.getBoundingClientRect().top - containerTop);

      if (depths.size === targets.size) {
        break;
      }
    }
  }

  return depths;
};

/** The place of a row of a drawn page in the window, or undefined when the page lacks it. */
export const rowBox = (root: ShadowRoot, layout: Layout, row: number): DOMRect | undefined =>
  rowsOf(root, '[data-line]', layout)
    .find((line) => line.row === row)
    ?.element.getBoundingClientRect();
