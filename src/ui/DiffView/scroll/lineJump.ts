import type { HiddenCode } from '../arranging/hiddenCode.ts';
import { blockWith, closestCode, stretchesIn } from '../arranging/quietDiff.ts';
import type { Gaps } from '../gaps/gaps.ts';
import { waitWhile } from '../kept/waitWhile.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import type { Layout, Spot } from '../layout/place.ts';
import type { Documents } from '../layout/reviewLayout.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import { leadLines } from '../partMarks/currentStop.ts';
import type { Moving } from './moving.ts';
import type { ReadingSpot, TopPlace } from './readingSpot.ts';

/** A line to go to. */
export interface Aim extends Spot {
  /** Whether to open the hidden code that it is in. */
  readonly opens?: boolean | undefined;
}

interface Context {
  readonly signal: AbortSignal;
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly documents: Pick<Documents, 'rendered'>;
  readonly gaps: Gaps;
  readonly spot: ReadingSpot;
  readonly move: Pick<Moving, 'pick' | 'toMatch' | 'visit'>;
  readonly screen: Pick<ReviewDrawing, 'draw' | 'forget'>;
  readonly layout: () => Layout;
  readonly rowHeight: () => number;
  readonly list: { readonly placeAtTop: () => TopPlace };
  readonly hidden: Pick<HiddenCode, 'openGap'>;
  /** Shows the hidden lines whose number became known. */
  readonly late: { readonly show: () => void };
  /** Opens a closed file. */
  readonly open: (index: number) => void;
  readonly clearSelection: () => void;
  readonly cancelSwap: () => void;
  readonly settleLine: () => void;
}

/** Goes to a line that something outside the diff points at. */
export interface LineJump {
  /** Goes to a line of a file, or to the code closest to it, and opens the file. */
  readonly toLine: (index: number, line: Aim) => void;
  /** Remembers what is at the top, for `goBack`. */
  readonly remember: () => void;
  readonly goBack: () => void;
}

export const lineJump = ({
  signal,
  laid,
  documents,
  gaps,
  spot,
  move,
  screen,
  layout,
  rowHeight,
  list,
  hidden,
  late,
  open,
  clearSelection,
  cancelSwap,
  settleLine,
}: Context): LineJump => {
  const left: TopPlace[] = [];
  /** Tells a jump whether a newer one came after it. */
  let jumps = 0;

  const stretches = (index: number) => stretchesIn(laid.plan.blocks, index, layout(), gaps);

  const goTo = (index: number, { side, line }: Spot) => {
    const place = closestCode(stretches(index), side, line);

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
  };

  /** Opens the hidden code that a line is in, and says whether it can. */
  const openAround = (index: number, { side, line }: Spot) => {
    const { block } = blockWith(stretches(index), side, line) ?? {};

    if (block?.gap === undefined || block.rows !== undefined) {
      return false;
    }

    hidden.openGap(index, block.gap, 'all');

    return true;
  };

  /** The hidden code at the end of a file opens only once its length is known. */
  const openEnd = async (index: number, aim: Spot, jump: number) => {
    // A reader who went on must not be brought back.
    const isHere = () => jump === jumps && (spot.chosen?.index ?? spot.current) === index;

    await waitWhile(() => isHere() && gaps.awaitsEnd(index), signal);

    if (!isHere() || signal.aborted) {
      return;
    }

    late.show();

    if (openAround(index, aim)) {
      goTo(index, aim);
    }
  };

  return {
    toLine(index, { opens = false, ...aim }): void {
      const { side, line } = aim;
      const jump = ++jumps;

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

      const isOpened = opens && openAround(index, aim);

      goTo(index, aim);

      if (opens && !isOpened && gaps.awaitsEnd(index)) {
        openEnd(index, aim, jump).catch(reportError);
      }
    },
    remember(): void {
      left.push(list.placeAtTop());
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
