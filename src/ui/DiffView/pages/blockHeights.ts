import type { Documents } from '../layout/reviewLayout.ts';
import { isReserved } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { StopDepths } from '../partMarks/stopDepths.ts';
import type { Row } from '../prose/markdown.ts';

interface Context {
  readonly node: HTMLElement;
  readonly mounted: MountedBlocks;
  /** The height of each page that was drawn. */
  readonly pages: Map<number, number>;
  readonly documents: Documents;
  /** The row that each drawn row of a document shows. */
  readonly rowNodes: WeakMap<Element, Row>;
  readonly depths: Pick<StopDepths, 'measure'>;
}

/** Measures the drawn blocks, because their heights are a guess before that. */
export interface BlockHeights {
  readonly isOnScreen: (element: Element) => boolean;
  /** Whether the code on screen is drawn, and the plan knows how tall it is. */
  readonly isDrawn: () => boolean;
  /** Measures a block. Says whether it has another height than was known. */
  readonly measure: (element: HTMLElement) => boolean;
  /** Takes in what the browser measured. Says whether some height is another one. */
  readonly read: (entries: readonly ResizeObserverEntry[]) => boolean;
  /** Drops the heights of what is off screen, because its text now wraps or looks different. */
  readonly forget: () => void;
}

export const blockHeights = ({
  node,
  mounted,
  pages,
  documents,
  rowNodes,
  depths,
}: Context): BlockHeights => {
  const isOnScreen = (element: Element) => {
    const { top, bottom } = node.getBoundingClientRect();
    const box = element.getBoundingClientRect();

    return box.bottom > top + 1 && box.top < bottom - 1;
  };

  const record = (element: HTMLElement, height: number): boolean => {
    if (height <= 0 || height === Number(element.dataset.height)) {
      return false;
    }

    element.dataset.height = String(height);
    const row = rowNodes.get(element);

    if (row) {
      documents.measured.set(row, height);
    } else {
      pages.set(Number(element.dataset.page), height);
    }

    return true;
  };

  const measure = (element: HTMLElement) => record(element, element.getBoundingClientRect().height);

  return {
    isOnScreen,
    isDrawn: () =>
      Array.from(mounted.values()).every(({ element, failed: isBroken }) => {
        const planned = element.dataset.height;

        if (isBroken === true || planned === undefined || !isOnScreen(element)) {
          return true;
        }

        const { height } = element.getBoundingClientRect();

        return !isReserved(element) && Math.abs(height - Number(planned)) < 1;
      }),
    measure,
    read(entries): boolean {
      let changed = false;
      const resizedItems: Mounted[] = [];

      for (const { target, borderBoxSize } of entries) {
        const height = borderBoxSize[0]?.blockSize ?? target.getBoundingClientRect().height;

        if (target instanceof HTMLElement && target !== node && record(target, height)) {
          changed = true;
          const page = target.dataset.page;
          const item = page === undefined ? undefined : mounted.get(Number(page));

          if (item?.block.rows !== undefined) {
            resizedItems.push(item);
          }
        }
      }

      if (resizedItems.length > 0) {
        depths.measure(resizedItems);
      }

      return changed;
    },
    forget(): void {
      pages.clear();
      documents.measured = new WeakMap();
      documents.estimates.clear();

      for (const item of mounted.values()) {
        const { element } = item;

        item.stopDepths = undefined;

        if (element.dataset.height === undefined) {
          continue;
        }

        delete element.dataset.height;

        // Until it is drawn, a page keeps the height reserved for it at the old width. A page that
        // cannot load keeps it too.
        if (!isReserved(element)) {
          measure(element);
        }
      }
    },
  };
};
