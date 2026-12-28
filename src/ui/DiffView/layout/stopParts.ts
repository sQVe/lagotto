import { holdsLine } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import type { Pages } from '../../../core/review.ts';
import { pagesIn } from './place.ts';
import type { Layout } from './place.ts';
import type { FileEntry } from './reviewLayout.ts';

type ListedStop = NonNullable<Pages['stops']>[number];
type Edit = NonNullable<Pages['edits']>[number];

/** The old and the new line in a row, if it has them. */
interface RowLines {
  readonly old: number | undefined;
  readonly new: number | undefined;
}

/** The lines on a page with the rows they are drawn in, once the page is there. */
export type RowsOn = (
  file: FileEntry,
  page: number,
) => readonly (RowLines & { readonly row: number })[] | undefined;

/** The lines in a row of an edit, when nothing says which ones are drawn beside each other. */
const inOrder = ([, old, removed, next, added]: Edit, layout: Layout, row: number): RowLines => {
  const line = layout === 'unified' ? row - removed : row;

  return {
    old: row < removed ? old + row : undefined,
    new: line >= 0 && line < added ? next + line : undefined,
  };
};

/** The lines in each row of a file, as its pages in two columns are drawn. */
const drawnRows = (file: FileEntry, rowsOn: RowsOn) => {
  const pages = new Map<number, ReadonlyMap<number, RowLines>>();

  const readPage = (page: number) => {
    const known = pages.get(page);

    if (known) {
      return known;
    }

    const rows = new Map<number, RowLines>();

    // Each side of a row is a line of its own here.
    for (const { row, old, new: next } of rowsOn(file, page) ?? []) {
      const other = rows.get(row);

      rows.set(row, { old: old ?? other?.old, new: next ?? other?.new });
    }

    pages.set(page, rows);

    return rows;
  };

  let place = 0;
  let above = 0;

  return (row: number): RowLines | undefined => {
    while (row < above) {
      place--;
      above -= file.pages[place] ?? 0;
    }

    while (row >= above + (file.pages[place] ?? Infinity)) {
      above += file.pages[place] ?? 0;
      place++;
    }

    return readPage(file.first + place).get(row - above);
  };
};

/** The rows of an edit, from the top down. */
const rowsOf = (edit: Edit, layout: Layout, drawnAt: ReturnType<typeof drawnRows>) => {
  const [start, , removed, next, added] = edit;
  const count = layout === 'unified' ? removed + added : Math.max(removed, added);
  // Only then does the renderer choose which lines go beside each other.
  const isPaired = layout === 'split' && removed !== added && Math.min(removed, added) > 0;
  let below = 0;

  const at = (row: number): RowLines =>
    (isPaired ? drawnAt(start + row) : undefined) ?? inOrder(edit, layout, row);

  /** The stop at a row, with its old line when only removed lines follow. */
  const stopAt = (row: number): ListedStop => {
    below = Math.max(below, row);

    while (below < count && at(below).new === undefined) {
      below++;
    }

    const line = below < count ? at(below).new : undefined;
    const { old } = at(row);

    return line === undefined && old !== undefined
      ? [start + row, next + added, old]
      : [start + row, line ?? next + added];
  };

  return { count, at, stopAt };
};

/**
 * The changes of a file in a layout, each parted where viewed lines meet lines that are left. A row
 * with a line in both columns is viewed when both lines are.
 */
export const stopParts = (
  file: FileEntry,
  layout: Layout,
  viewed: Lines | undefined,
  rowsOn: RowsOn = () => undefined,
): readonly ListedStop[] => {
  const { stops: listed = [], edits = [] } = pagesIn(file, layout);

  if (!viewed) {
    return listed;
  }

  const drawnAt = drawnRows(file, rowsOn);
  const parts: ListedStop[] = [];
  let next = 0;
  let wasViewed: boolean | undefined;

  const isViewed = ({ old, new: added }: RowLines) => {
    const isOldViewed = old === undefined || holdsLine(viewed.old, old);
    const isNewViewed = added === undefined || holdsLine(viewed.new, added);

    return isOldViewed && isNewViewed;
  };

  for (const edit of edits) {
    const [start] = edit;

    for (let stop = listed[next]; stop && stop[0] <= start; stop = listed[next]) {
      parts.push(stop);
      wasViewed = undefined;
      next++;
    }

    const rows = rowsOf(edit, layout, drawnAt);

    for (let row = 0; row < rows.count; row++) {
      const isNow = isViewed(rows.at(row));

      if (wasViewed !== undefined && isNow !== wasViewed) {
        parts.push(rows.stopAt(row));
      }

      wasViewed = isNow;
    }
  }

  return [...parts, ...listed.slice(next)];
};
