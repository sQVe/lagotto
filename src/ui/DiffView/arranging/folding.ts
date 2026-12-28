import { rowHeights } from '../../../kit/style/rowHeights.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import { headerTolerance } from '../layout/reviewLayout.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';

type IsClosed = (index: number) => boolean;

interface Context {
  /** The closed files. */
  readonly collapsed: Set<number>;
  readonly listed: () => readonly number[];
  readonly states: {
    readonly viewed: ReadonlySet<number>;
    readonly isViewed: (index: number) => boolean;
  };
  readonly laid: Pick<LaidOut, 'startOf'>;
  readonly spot: ReadingSpot;
  readonly scroller: Pick<Scroller, 'scrollPosition' | 'seek'>;
  /** Where to scroll for a file, or for what was chosen in it. */
  readonly topFor: (index: number) => number;
  /** Makes a file the current one without going there. */
  readonly pick: (index: number) => void;
  readonly cancelSwap: () => void;
  readonly showFiles: () => void;
  readonly draw: () => void;
  readonly report: (closed: readonly number[]) => void;
}

/** Closes and opens files, and keeps their headers where they are on screen. */
export interface Folding {
  /**
   * Closes the files that are viewed now, and opens those that no longer are. Files that were just
   * finished stay open. One that the reader opened or closed already stays as it is, also where it
   * is scrolled.
   */
  readonly follow: (earlier: ReadonlySet<number>, finishing: readonly number[]) => void;
  readonly toggle: (index: number) => void;
  /** Closes or opens every listed file, and keeps the header of the current one where it is. */
  readonly turnAll: (closed: boolean) => void;
  /** Opens a closed file, and keeps its header where it is. */
  readonly expand: (index: number) => void;
  /** Opens a file, and leaves it to the caller to lay the review out again. */
  readonly open: (index: number) => void;
}

export const folding = ({
  collapsed,
  listed,
  states,
  laid: { startOf },
  spot,
  scroller: { scrollPosition, seek },
  topFor,
  pick,
  cancelSwap,
  showFiles,
  draw,
  report,
}: Context): Folding => {
  let finished = new Set<number>();

  const setClosed = (indices: readonly number[], isClosed: IsClosed) => {
    for (const index of indices) {
      if (isClosed(index)) {
        collapsed.add(index);
      } else {
        collapsed.delete(index);
      }
    }

    report([...collapsed]);
  };

  /** The file whose header stays when files close or open, given which they are. */
  const keptAmong = (indices: readonly number[]) => {
    // The gap above a file goes when both files are closed, so the one at the top is no guide.
    const [only] = indices;
    const isAlone = indices.length === 1 && only !== undefined && spot.isBelow(only);

    return isAlone ? only : spot.current;
  };

  const fold = (indices: readonly number[], isClosed: IsClosed, kept = keptAmong(indices)) => {
    spot.checkChosen();
    spot.stopSettling();
    indices.forEach(spot.forgetChange);
    setClosed(indices, isClosed);

    const offset = indices.includes(spot.current) ? 0 : scrollPosition() - startOf(kept);
    // Without the gap below a closed file, the same offset can be in the next file.
    const furthest = collapsed.has(kept) ? rowHeights.fileHeader - headerTolerance - 1 : offset;

    cancelSwap();
    showFiles();
    seek(startOf(kept) + Math.min(offset, furthest));

    draw();
  };

  return {
    follow(earlier, finishing): void {
      const wasFinished = finished;

      finished = new Set(finishing);

      const turned = Array.from(new Set([...states.viewed, ...earlier])).filter((index) => {
        const isViewed = states.isViewed(index);
        const isNews = isViewed !== earlier.has(index) || wasFinished.has(index);
        const isDone = isNews && !finished.has(index);

        return isDone && isViewed !== collapsed.has(index);
      });

      if (turned.length > 0) {
        fold(turned, states.isViewed);
      }
    },
    toggle(index): void {
      fold([index], (other) => !collapsed.has(other));
    },
    expand(index): void {
      if (collapsed.has(index)) {
        fold([index], () => false);
      }
    },
    turnAll(closed): void {
      spot.checkChosen();

      const turned = listed().filter((index) => collapsed.has(index) !== closed);
      const index = spot.chosen?.index ?? spot.current;
      const isTurned = turned.includes(index);
      const keepsLines = index === spot.current && !isTurned;
      const isAway = index !== spot.current && !spot.isBelow(index);

      if (turned.length === 0) {
        return;
      }

      pick(index);

      // The reader can be far below the header of a file that stays as it is.
      if (!spot.chosen || keepsLines || isAway) {
        fold(turned, () => closed, spot.current);

        return;
      }

      spot.stopSettling();

      if (isTurned) {
        spot.forgetChange(index);
      }

      spot.chosen.below = Math.max(0, startOf(index) - scrollPosition());
      spot.chosen.settling = true;
      setClosed(turned, () => closed);
      showFiles();
      seek(topFor(index));
      draw();
    },
    open(index): void {
      if (collapsed.has(index)) {
        setClosed([index], () => false);
      }
    },
  };
};
