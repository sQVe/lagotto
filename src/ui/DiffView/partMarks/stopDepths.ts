import { connectedRows } from '../layout/connectedRows.ts';
import type { Layout, Side } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import { rowBox, rowDepths } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { drawnIn, isReserved } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';

interface Context {
  readonly mounted: MountedBlocks;
  readonly stops: Pick<StopList, 'ofBlock'>;
  readonly drawing: () => {
    readonly layout: Layout;
    readonly connected: boolean;
    readonly wrap: boolean;
  };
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
  /** The same with the comments below it, where the columns are not level. */
  readonly noteEndOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  /** How far below the top of its block the line of one version in a row is. */
  readonly lineDepthOf: (place: Pick<Stop, 'block' | 'row'>, side: Side | undefined) => number;
  /** Whether no row starts above an earlier one. The lines of connected columns are not level. */
  readonly isLevel: () => boolean;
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

    if (drawing().connected) {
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

  const startsIn = (block: Block) => stops.ofBlock(block).map((stop) => stop.row);

  const boxOf = (drawn: ShadowRoot, { block, row }: Pick<Stop, 'block' | 'row'>) =>
    drawing().connected
      ? connectedRows(drawn).extentOf(row, startsIn(block))
      : rowBox(drawn, drawing().layout, row);

  const depthsIn = (drawn: ShadowRoot, rows: readonly number[], containerTop: number) => {
    if (!drawing().connected) {
      return rowDepths(drawn, drawing().layout, new Set(rows), containerTop);
    }

    const { extentOf } = connectedRows(drawn);

    const depths = rows.flatMap((row) => {
      const extent = extentOf(row, rows);

      return extent ? [[row, extent.top - containerTop] as const] : [];
    });

    return new Map(depths);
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

    const containerTop = item.element.getBoundingClientRect().top;
    const depths = depthsIn(drawn, startsIn(item.block), containerTop);

    item.stopDepths = depths;

    return depths;
  };

  const measuredDepth = (item: Mounted, drawn: ShadowRoot, row: number): number | undefined => {
    const measured = measureItem(item)?.get(row);

    if (measured !== undefined) {
      return measured;
    }

    const top = boxOf(drawn, { block: item.block, row })?.top;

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
    const box = drawn && boxOf(drawn, { block, row });

    return item && box
      ? box.bottom - item.element.getBoundingClientRect().top
      : depthOf({ block, row }) + rowHeight();
  };

  const noteEndOf: StopDepths['noteEndOf'] = (place) => {
    const { block, row } = place;
    const item = mounted.get(blockKey(block));
    const drawn = item && !isDrawing() ? drawnIn(mounted, block.page) : undefined;
    const end = drawn && connectedRows(drawn).noteEndOf(row, startsIn(block));

    return item && end !== undefined
      ? end - item.element.getBoundingClientRect().top
      : bottomOf(place);
  };

  const lineDepthOf: StopDepths['lineDepthOf'] = (place, side) => {
    const { block, row } = place;
    const item = mounted.get(blockKey(block));
    const isApart = drawing().connected && block.rows !== undefined && !isDrawing();
    const drawn = isApart ? drawnIn(mounted, block.page) : undefined;
    const line = drawn && connectedRows(drawn).lineIn(row, side);

    return item && line
      ? line.getBoundingClientRect().top - item.element.getBoundingClientRect().top
      : depthOf(place);
  };

  return {
    depthOf,
    bottomOf,
    noteEndOf,
    lineDepthOf,
    isLevel: () => !drawing().connected,
    measure(items): void {
      for (const item of items) {
        item.stopDepths = undefined;
        measureItem(item);
      }
    },
    isUnwrapped,
  };
};
