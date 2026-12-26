import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey, locate } from '../layout/reviewLayout.ts';
import { panTo } from '../matchMarks.ts';
import type { MatchMarks } from '../matchMarks.ts';
import { drawnIn } from '../mounted.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { BlockHeights } from '../pages/blockHeights.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import type { CurrentStop } from '../partMarks/currentStop.ts';
import { distanceTo } from './heldLine.ts';
import type { ReadingSpot } from './readingSpot.ts';
import type { Scroller } from './scroller.ts';

interface Context {
  readonly signal: AbortSignal;
  readonly laid: Pick<LaidOut, 'plan' | 'renew'>;
  readonly mounted: MountedBlocks;
  readonly scroller: Pick<Scroller, 'resize' | 'scrollPosition' | 'seek'>;
  readonly spot: Pick<ReadingSpot, 'checkChosen' | 'checkHeld' | 'chosen' | 'held'>;
  readonly reading: Pick<CurrentStop, 'chosen' | 'isWhole' | 'matchPlace' | 'topFor'>;
  readonly rangeIn: MatchMarks['rangeIn'];
  readonly heights: Pick<BlockHeights, 'measure'>;
  readonly screen: Pick<ReviewDrawing, 'draw' | 'isCurrent'>;
  /** Shows the code of a new place once it is read. */
  readonly finishSwap: () => void;
}

/** Moves the reader’s place back once its page is drawn, because until then it is a guess. */
export interface Settling {
  /** Moves back what was chosen, or else the held line. */
  readonly settle: () => void;
  /** Does so after a page loaded, together with other pages that load now. */
  readonly schedule: () => void;
  /**
   * Whether an action has to wait until the page at the top is drawn, because only a drawn page
   * tells which line is there. It then runs later.
   */
  readonly waitForTop: (action: () => void, file?: number) => boolean;
  /** Runs what waits. */
  readonly resume: () => void;
}

export const settling = ({
  signal,
  laid,
  mounted,
  scroller: { scrollPosition, seek, resize },
  spot,
  reading,
  rangeIn,
  heights,
  screen,
  finishSwap,
}: Context): Settling => {
  const { draw } = screen;
  const waiting: (() => void)[] = [];
  let isScheduled = false;

  const resume = () => {
    waiting.splice(0).forEach((action) => {
      action();
    });
  };

  // A line can be past the height planned for its page, where another page would show.
  const measurePage = (element: HTMLElement) => {
    if (heights.measure(element)) {
      laid.renew();
      resize(true);
    }
  };

  const panToMatch = () => {
    const place = reading.matchPlace();
    const item = place && mounted.get(blockKey(place.block));
    const range = item && rangeIn(item.element);

    if (spot.chosen?.match === 'found' && range) {
      spot.chosen.match = 'panned';
      panTo(range);
    }
  };

  /** Once both changes are in place, a comment box that opens there may not scroll them away. */
  const stayWithMarked = () => {
    if (spot.chosen?.marked !== undefined && reading.isWhole(spot.chosen)) {
      spot.chosen.settling = false;
    }
  };

  const settleChange = (index: number) => {
    const block = reading.matchPlace()?.block ?? reading.chosen()?.block;
    const element = block && mounted.get(blockKey(block))?.element;

    if (element && drawnIn(mounted, block.page)) {
      measurePage(element);
    }

    const top = reading.topFor(index);

    if (!screen.isCurrent() || Math.abs(top - scrollPosition()) >= 1) {
      seek(top);
      draw();
    }

    stayWithMarked();
    panToMatch();
  };

  const restoreLine = () => {
    const line = spot.checkHeld();
    const drawn = line && drawnIn(mounted, line.place.page);
    const element = line && mounted.get(line.place.page)?.element;

    if (!drawn || !element) {
      return;
    }

    measurePage(element);

    const page = laid.plan.blocks.find((block) => blockKey(block) === line.place.page);
    const distance = distanceTo(drawn, line, element.getBoundingClientRect().top);

    if (!page || distance === undefined) {
      return;
    }

    const top = page.top + distance;

    if (screen.isCurrent() && Math.abs(top - scrollPosition()) < 1) {
      return;
    }

    seek(top);
    line.scroll = scrollPosition();
    draw();
  };

  const settle = () => {
    spot.checkChosen();

    // A pick that is still finding its place comes before the row at the top.
    if (spot.chosen?.settling !== true) {
      restoreLine();
    } else if (spot.chosen.change !== undefined || spot.chosen.match) {
      settleChange(spot.chosen.index);
    }
  };

  const settleLoaded = () => {
    isScheduled = false;

    if (!signal.aborted) {
      finishSwap();

      if (spot.chosen?.settling === true || spot.held !== undefined) {
        settle();
      }

      resume();
    }
  };

  return {
    settle,
    schedule(): void {
      if (!isScheduled) {
        isScheduled = true;
        queueMicrotask(settleLoaded);
      }
    },
    waitForTop(action, file): boolean {
      draw();

      const block = laid.plan.blocks[locate(laid.plan.blocks, scrollPosition())];

      if (block?.rows === undefined || (file ?? block.index) !== block.index) {
        return false;
      }

      const late = mounted.get(block.page)?.loading === true;

      if (late) {
        waiting.push(action);
      }

      return late;
    },
    resume,
  };
};
