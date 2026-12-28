import type { Layout } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import { rowBox, rowDepths } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { drawnIn, isReserved } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';

interface Context {
  readonly mounted: MountedBlocks;
  readonly stops: Pick<StopList, 'ofBlock'>;
  readonly drawing: () => { readonly layout: Layout; readonly wrap: boolean };
  readonly rowHeight: () => number;
  /** Whether pages are being drawn, when each measurement would lay them out again. */
  readonly isDrawing: () => boolean;
}

/** Knows how far down their pages the changes are, also where long lines wrap. */
export interface StopDepths {
  /** How far below the top of its block a change is. Until its page is drawn, that is a guess. */
  readonly depthOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  /** How far below the top of its block a row ends, without the comment below it. */
  readonly bottomOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  readonly measure: (items: Iterable<Mounted>) => void;
  /** Whether every line has one row, so that nothing has to be measured. */
  readonly isUnwrapped: (item: Mounted) => boolean;
}

const subpixel = 0.5;

export const stopDepths = ({
  mounted,
  stops,
  drawing,
  rowHeight,
  isDrawing,
}: Context): StopDepths => {
  const isUnwrapped = ({ block, element, slot }: Mounted): boolean => {
    // A comment pushes down the lines below it.
    if (slot && slot.notes.length > 0) {
      return false;
    }

    if (!drawing().wrap) {
      return true;
    }

    const planned = element.dataset.height;
    const isMeasured = planned !== undefined && !isReserved(element);

    return (
      block.rows !== undefined &&
      isMeasured &&
      Math.abs(Number(planned) - block.rows * rowHeight()) < subpixel
    );
  };

  const measureItem = (item: Mounted): Map<number, number> | undefined => {
    if (item.stopDepths) {
      return item.stopDepths;
    }

    if (isUnwrapped(item)) {
      return undefined;
    }

    const drawn = drawnIn(mounted, item.block.page);

    if (!drawn) {
      return undefined;
    }

    const rows = stops.ofBlock(item.block).map((stop) => stop.row);
    const containerTop = item.element.getBoundingClientRect().top;
    const depths = rowDepths(drawn, drawing().layout, new Set(rows), containerTop);

    item.stopDepths = depths;

    return depths;
  };

  const measuredDepth = (item: Mounted, drawn: ShadowRoot, row: number): number | undefined => {
    const measured = measureItem(item)?.get(row);

    if (measured !== undefined) {
      return measured;
    }

    const top = rowBox(drawn, drawing().layout, row)?.top;

    return top === undefined ? undefined : top - item.element.getBoundingClientRect().top;
  };

  const depthOf = ({ block, row }: Pick<Stop, 'block' | 'row'>): number => {
    const item = mounted.get(blockKey(block));

    if (!item || block.rows === undefined || isUnwrapped(item)) {
      return row * rowHeight();
    }

    const cached = item.stopDepths?.get(row);

    if (cached !== undefined) {
      return cached;
    }

    const drawn = drawnIn(mounted, block.page);
    const measured = drawn && !isDrawing() ? measuredDepth(item, drawn, row) : undefined;

    if (measured !== undefined) {
      return measured;
    }

    // A page that cannot load says so in its first row.
    const isMissing = item.loading === false && !drawn;

    return isMissing ? 0 : row * rowHeight();
  };

  const bottomOf = ({ block, row }: Pick<Stop, 'block' | 'row'>): number => {
    const item = mounted.get(blockKey(block));

    if (block.rows === undefined) {
      const notes = item?.element.querySelector('.rowNotes')?.getBoundingClientRect();

      return item && notes ? notes.top - item.element.getBoundingClientRect().top : block.height;
    }

    const isKnown = !item || isUnwrapped(item) || isDrawing();
    const drawn = isKnown ? undefined : drawnIn(mounted, block.page);
    const box = drawn && rowBox(drawn, drawing().layout, row);

    return item && box
      ? box.bottom - item.element.getBoundingClientRect().top
      : depthOf({ block, row }) + rowHeight();
  };

  return {
    depthOf,
    bottomOf,
    measure(items): void {
      for (const item of items) {
        item.stopDepths = undefined;
        measureItem(item);
      }
    },
    isUnwrapped,
  };
};
