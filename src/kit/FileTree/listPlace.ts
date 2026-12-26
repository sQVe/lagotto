import type { FileTreeVisibleRow } from '@pierre/trees';

import { rowHeights } from '../style/rowHeights.ts';

type Row = Pick<
  FileTreeVisibleRow,
  'index' | 'ancestorPaths' | 'isFocused' | 'isSelected' | 'path'
>;

interface Kept {
  /** The current file, unless it can have another number afterwards. */
  readonly index: number | undefined;
  readonly top: number;
  /** Whether the reader looked at another part of the list than the current file. */
  readonly isLeft: boolean;
}

interface ListPlace {
  /** Remembers where the list is, before its rows change. Files that were just dropped keep it too. */
  readonly keep: (index: number | undefined, isDropped: boolean) => void;
  readonly forget: () => void;
  /** Goes back there, when the reader looked at that part. */
  readonly restore: (index: number) => void;
  readonly close: () => void;
}

/** Keeps the part of the list that the reader looks at. */
export const listPlace = (
  node: HTMLElement,
  /** The row that shows the current file. */
  currentRow: () => string | undefined,
): ListPlace => {
  const shadow = () => node.firstElementChild?.shadowRoot;

  const scroller = () =>
    shadow()?.querySelector<HTMLElement>('[data-file-tree-virtualized-scroll]');

  const isSeen = () => {
    const { top, bottom } = (scroller() ?? node).getBoundingClientRect();
    const path = currentRow();
    const items = shadow()?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [];
    const drawn = Array.from(items);
    const row = drawn.find(({ dataset }) => dataset['itemPath'] === path);
    const place = row?.getBoundingClientRect();

    return place !== undefined && place.bottom > top && place.top < bottom;
  };

  let kept: Kept | undefined;
  let restoring = 0;

  return {
    keep(index, isDropped): void {
      kept = { index, top: scroller()?.scrollTop ?? 0, isLeft: isDropped || !isSeen() };
    },
    forget(): void {
      kept = undefined;
    },
    restore(index): void {
      const { top = 0, isLeft = false, index: before = index } = kept ?? {};

      kept = undefined;
      cancelAnimationFrame(restoring);

      if (!isLeft || before !== index) {
        return;
      }

      scroller()?.scrollTo(0, top);

      // The tree scrolls as it draws, so go back after that and before anything shows.
      restoring = requestAnimationFrame(() => {
        scroller()?.scrollTo(0, top);
      });
    },
    close(): void {
      cancelAnimationFrame(restoring);
    },
  };
};

/** Whether a row shows in a list of this height, below the folders that stick to the top. */
const isInSight = ({ index, ancestorPaths }: Row, scrolled: number, height: number) => {
  const { fileRow } = rowHeights;
  const top = index * fileRow - scrolled;
  // The patch of the tree leaves room for one row below those folders.
  const folders = Math.min(ancestorPaths.length, Math.floor(height / fileRow) - 1);

  // At a fractional display scale, both sizes are rounded and can be short by a part of a pixel.
  return top + 1 >= folders * fileRow && top + fileRow <= height + 1;
};

/**
 * The row that the reader picked and that goes out of sight when the height of the list changes.
 * What appears below the list can cover its end, and more folders stick to the top of a higher one.
 * This looks at places in the list, because the tree moves a picked row that it stops drawing.
 */
export const coveredPick = (
  rows: readonly Row[],
  scrolled: number,
  before: number,
  after: number,
): Row | undefined => {
  const seen = rows.filter((row) => isInSight(row, scrolled, before));
  const picked = seen.findLast(({ isFocused, isSelected }) => isFocused || isSelected);

  return picked && !isInSight(picked, scrolled, after) ? picked : undefined;
};
