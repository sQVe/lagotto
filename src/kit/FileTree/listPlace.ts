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
