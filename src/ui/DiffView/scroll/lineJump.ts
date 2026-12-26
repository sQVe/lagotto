import { closestCode, stretchesIn } from '../arranging/quietDiff.ts';
import type { Gaps } from '../gaps/gaps.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import type { Layout, Spot } from '../layout/place.ts';
import type { Documents } from '../layout/reviewLayout.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import { leadLines } from '../partMarks/currentStop.ts';
import type { Moving } from './moving.ts';
import type { ReadingSpot, TopPlace } from './readingSpot.ts';

interface Context {
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly documents: Pick<Documents, 'rendered'>;
  readonly gaps: Gaps;
  readonly spot: ReadingSpot;
  readonly move: Pick<Moving, 'pick' | 'toMatch' | 'visit'>;
  readonly screen: Pick<ReviewDrawing, 'draw' | 'forget'>;
  readonly layout: () => Layout;
  readonly rowHeight: () => number;
  readonly placeAtTop: () => TopPlace;
  /** Opens a closed file. */
  readonly open: (index: number) => void;
  readonly clearSelection: () => void;
  readonly cancelSwap: () => void;
  readonly settleLine: () => void;
}

/** Goes to a line that something outside the diff points at. */
export interface LineJump {
  /** Goes to a line of a file, or to the code closest to it, and opens the file. */
  readonly toLine: (index: number, line: Spot) => void;
  /** Remembers what is at the top, for `goBack`. */
  readonly remember: () => void;
  readonly goBack: () => void;
}

export const lineJump = ({
  laid,
  documents,
  gaps,
  spot,
  move,
  screen,
  layout,
  rowHeight,
  placeAtTop,
  open,
  clearSelection,
  cancelSwap,
  settleLine,
}: Context): LineJump => {
  const left: TopPlace[] = [];

  return {
    toLine(index, { side, line }): void {
      open(index);

      if (!laid.plan.starts.has(index)) {
        return;
      }

      clearSelection();

      // The rows of a document have no numbers, so look for the row that stands for the line.
      if (documents.rendered.has(index)) {
        const kind = side === 'left' ? 'removed' : 'unchanged';
        const lines = [{ file: index, kind, line, count: 0 }] as const;

        move.toMatch(index, { query: '', lines, row: 0, nth: 0 });

        return;
      }

      const place = closestCode(stretchesIn(laid.plan.blocks, index, layout(), gaps), side, line);

      if (!place) {
        move.visit(index);

        return;
      }

      cancelSwap();
      screen.forget();
      spot.lost = undefined;
      spot.chosen = undefined;
      spot.seekLine({ place, offset: 0, top: leadLines * rowHeight(), index, scroll: 0 });
      move.pick(index);
      screen.draw();
      settleLine();
    },
    remember(): void {
      left.push(placeAtTop());
    },
    goBack(): void {
      const place = left.pop();

      if (place) {
        clearSelection();
        cancelSwap();
        spot.chosen = undefined;
        spot.held = undefined;
        spot.lost = undefined;
        spot.returnTo(place.anchor, place.delta);
        screen.draw();
      }
    },
  };
};
