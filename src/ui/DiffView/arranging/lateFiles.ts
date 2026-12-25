import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { StageSwap } from '../pages/stageSwap.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { HiddenCode } from './hiddenCode.ts';
import type { Resizing } from './resizing.ts';

interface Context {
  readonly signal: AbortSignal;
  readonly laid: LaidOut;
  readonly mounted: MountedBlocks;
  readonly scroller: Pick<Scroller, 'resize' | 'scale' | 'scrollPosition'>;
  readonly spot: ReadingSpot;
  readonly swap: Pick<StageSwap, 'finish' | 'isWaiting' | 'keepStage'>;
  readonly redraw: Resizing['redraw'];
  readonly hidden: Pick<HiddenCode, 'drawGaps'>;
  readonly refreshHeader: (index: number) => void;
  /** Tells how much of these files shows. */
  readonly reportShown: (indices: readonly number[]) => void;
}

/** Shows what the old versions of files tell: their last gaps, and the names beside the others. */
export interface LateFiles {
  /** The old version of a file is read. Files that come at once show together. */
  readonly add: (index: number) => void;
  readonly show: () => void;
  /** Shows them in the next frame, if there are any. */
  readonly schedule: () => void;
  readonly close: () => void;
}

export const lateFiles = ({
  signal,
  laid,
  mounted,
  scroller,
  spot,
  swap,
  redraw,
  hidden,
  refreshHeader,
  reportShown,
}: Context): LateFiles => {
  /** The files whose old version is read, but not shown yet. */
  const read = new Set<number>();
  let frame: number | undefined;

  const showFiles = (indices: ReadonlySet<number>) => {
    const previous = laid.plan;
    const previousScale = scroller.scale();
    const isInView = Array.from(mounted.values()).some(({ block }) => indices.has(block.index));

    spot.checkChosen();

    const line = spot.checkHeld();
    const anchor = spot.anchorAtTop();
    const delta = scroller.scrollPosition() - (anchor?.top ?? 0);

    laid.renew();
    scroller.resize(true);

    const isMoved =
      anchor !== undefined && laid.startOf(anchor.index) !== previous.starts.get(anchor.index);

    const isSettled = scroller.scale() === previousScale && spot.chosen?.settling !== true;

    if (!isInView && !isMoved && isSettled) {
      // Only what is further down moved, so the stage stays as it is. Changes are found by their
      // block, so the drawn pages take theirs from the new plan.
      for (const block of laid.plan.blocks) {
        const item = mounted.get(blockKey(block));

        if (item) {
          item.block = block;
        }
      }

      swap.keepStage();
      reportShown(Array.from(indices));

      return;
    }

    spot.holdPosition(anchor, delta);
    spot.holdLine(line);
    redraw();

    for (const index of indices) {
      hidden.drawGaps(index);
      refreshHeader(index);
    }
  };

  const show = () => {
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }

    // The pages that wait to be shown belong to the plan they were drawn for.
    if (swap.isWaiting() || read.size === 0 || signal.aborted) {
      return;
    }

    const indices = new Set(read);

    read.clear();
    showFiles(indices);
  };

  const schedule = () => {
    if (read.size > 0) {
      frame ??= requestAnimationFrame(show);
    }
  };

  return {
    add(index): void {
      read.add(index);
      schedule();
      swap.finish();
    },
    show,
    schedule,
    close(): void {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    },
  };
};
