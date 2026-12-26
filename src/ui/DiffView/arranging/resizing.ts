import type { LaidOut } from '../layout/laidOut.ts';
import type { TextWidth } from '../layout/textWidth.ts';
import type { BlockHeights } from '../pages/blockHeights.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { Settling } from '../scroll/settling.ts';
import type { HiddenCode } from './hiddenCode.ts';

type Entries = readonly ResizeObserverEntry[];

interface Context {
  readonly node: HTMLElement;
  readonly signal: AbortSignal;
  readonly laid: Pick<LaidOut, 'renew'>;
  readonly scroller: Pick<Scroller, 'during' | 'read' | 'resize' | 'scrollPosition'>;
  readonly spot: ReadingSpot;
  /** Whether all of the current change is on screen. */
  readonly isCurrentWhole: () => boolean;
  readonly width: TextWidth;
  readonly heights: Pick<BlockHeights, 'forget' | 'isDrawn' | 'read'>;
  readonly screen: Pick<ReviewDrawing, 'draw' | 'drawnTop' | 'expectSize' | 'expectsSize'>;
  readonly settling: Pick<Settling, 'settle'>;
  readonly hidden: () => Pick<HiddenCode, 'followFocus' | 'isFollowing'>;
}

/** Keeps the code at the top in place when blocks or the window get another size. */
export interface Resizing {
  /**
   * Holds the line at the top. A new width has already moved the text by the time anything can ask
   * where it was.
   */
  readonly noteLine: () => void;
  /** Draws again, with the reader’s place where it was. */
  readonly redraw: () => void;
  readonly follow: (entries: Entries) => void;
  /** Handles a new width that the browser has not told about yet. */
  readonly followWidth: () => void;
  readonly close: () => void;
}

const noteDelay = 80;

export const resizing = ({
  node,
  signal,
  laid,
  scroller,
  spot,
  isCurrentWhole,
  width,
  heights,
  screen,
  settling,
  hidden,
}: Context): Resizing => {
  const { scrollPosition } = scroller;
  let noting: ReturnType<typeof setTimeout> | undefined;

  const noteLine = () => {
    clearTimeout(noting);

    // Run on the next turn while focus or a pinned row waits; otherwise wait until scroll settles.
    const delay = hidden().isFollowing() || spot.pinned !== undefined ? 0 : noteDelay;

    noting = setTimeout(() => {
      if (width.isSame()) {
        hidden().followFocus();

        const line = spot.checkHeld() ?? spot.lineAtTop();
        const hasPinned = spot.pinned !== undefined && spot.pinned.scroll === scrollPosition();
        const canLetGo = line !== undefined || spot.pinned?.isBrief === true;
        const isPinned = hasPinned && !(canLetGo && heights.isDrawn());

        // A line survives a new width, which a block that it is in does not.
        spot.pinned = isPinned ? spot.pinned : undefined;
        spot.held = isPinned ? undefined : line;
      } else {
        sizes.followWidth();
      }
    }, delay);
  };

  const redraw = () => {
    if (!signal.aborted) {
      // Before the page is drawn anew, because its old place can now belong to another page.
      settling.settle();
      screen.draw();

      if (spot.chosen?.settling === true || spot.held?.scroll === screen.drawnTop()) {
        settling.settle();
      }

      noteLine();
    }
  };

  const isChosenResized = () =>
    spot.chosen !== undefined && spot.chosen.viewport !== node.clientHeight;

  const checkWidth = (): boolean => {
    const changed = width.renew();

    if (changed) {
      heights.forget();
    }

    return changed;
  };

  /** Takes in new heights and a new width. Says whether they moved anything. */
  const remeasure = (entries: Entries, top: number): boolean => {
    const line = spot.checkHeld();
    const lost = spot.lost?.scroll === node.scrollTop ? spot.lost : undefined;
    const anchor = spot.anchorAtTop();
    const rewrapped = checkWidth();
    const changed = heights.read(entries) || rewrapped || isChosenResized();

    if (changed && anchor) {
      const delta = top - anchor.top;

      laid.renew();
      scroller.resize(true);
      spot.holdPosition(anchor, delta);

      // A review that got shorter moved its end, and not the reader.
      if (lost) {
        lost.scroll = node.scrollTop;
      }
    } else if (entries.some(({ target }) => target === node)) {
      screen.expectSize();
    }

    spot.holdLine(line);

    return changed;
  };

  const adjust = (entries: Entries) => {
    spot.checkChosen();

    const physicalTop = node.scrollTop;
    const top = scroller.read(physicalTop);
    const view = { top, physicalTop, height: node.clientHeight };
    const isResized = isChosenResized() || !width.isSame();
    const changed = scroller.during(view, () => remeasure(entries, top));

    // A smaller window can leave the current change below the screen, or at its edge.
    if (isResized && spot.chosen?.marked !== undefined && !isCurrentWhole()) {
      spot.leaveMarked();
    }

    // At once after a new height, so no frame shows the new place with the pages not yet moved.
    if (changed) {
      redraw();
    } else if (screen.expectsSize()) {
      requestAnimationFrame(redraw);
    } else {
      noteLine();
    }
  };

  /**
   * Handles a new width. A scroll just before it has no line noted yet, so the held line moves along
   * until the text is in place.
   */
  const followWidth = (entries: Entries) => {
    const scroll = scrollPosition();
    const scrolledBy = spot.held ? scroll - spot.held.scroll : 0;

    if (spot.held && scrolledBy !== 0) {
      spot.held = { ...spot.held, top: spot.held.top - scrolledBy, scroll };
    }

    adjust(entries);

    if (scrolledBy !== 0) {
      spot.held = spot.lineAtTop();
    }
  };

  const sizes: Resizing = {
    noteLine,
    redraw,
    follow(entries): void {
      if (width.isSame()) {
        adjust(entries);
      } else {
        followWidth(entries);
      }
    },
    followWidth(): void {
      followWidth([]);
    },
    close(): void {
      clearTimeout(noting);
    },
  };

  return sizes;
};
