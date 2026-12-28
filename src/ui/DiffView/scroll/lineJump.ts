import { Struct } from 'effect';

import type { HiddenCode } from '../arranging/hiddenCode.ts';
import { blockWith, closestCode, numberOf, stretchesIn } from '../arranging/quietDiff.ts';
import type { Gaps } from '../gaps/gaps.ts';
import { waitWhile } from '../kept/waitWhile.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import type { Layout, Place, Side, Spot } from '../layout/place.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import { linesOn, readRows } from '../partMarks/changedRows.ts';
import { leadLines } from '../partMarks/currentStop.ts';
import type { Chosen } from '../partMarks/currentStop.ts';
import { isBefore } from '../selection/codeRange.ts';
import type { Selected } from '../selection/selection.ts';
import type { Moving } from './moving.ts';
import type { ReadingSpot, TopPlace } from './readingSpot.ts';

/** A line to go to. */
export interface Aim extends Spot {
  /** Whether to open the hidden code that it is in. */
  readonly opens?: boolean | undefined;
  /** The last line to select from there on. Without it, nothing is selected. */
  readonly to?: number | undefined;
}

interface Context {
  readonly signal: AbortSignal;
  readonly node: Pick<HTMLElement, 'clientHeight' | 'scrollTop'>;
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly documents: Pick<Documents, 'rendered'>;
  readonly gaps: Gaps;
  readonly cache: Pick<PageCache, 'load'>;
  readonly diffOf: PageRenderer['diffOf'];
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
  readonly selected: () => readonly Selected[];
  readonly clearSelection: () => void;
  /** Selects from one line to another. */
  readonly selectLines: (first: Place, last: Place) => void;
  readonly cancelSwap: () => void;
  readonly settleLine: () => void;
}

interface Left {
  readonly place: TopPlace;
  /** The current file, which is not at the top when the diff ends below it. */
  readonly chosen: Pick<Chosen, 'index' | 'change'> | undefined;
}

/** Goes to a line that something outside the diff points at. */
export interface LineJump {
  /** Goes to a line of a file, or to the code closest to it, and opens the file. */
  readonly toLine: (index: number, line: Aim) => void;
  /** Remembers what is at the top and which file is current, for `goBack`. */
  readonly remember: () => void;
  readonly goBack: () => void;
}

/** Says the same of two selections that start and end at the same places. */
const nameSelection = (parts: readonly Selected[]) =>
  parts
    .flatMap((part) => {
      const ends = part.kind === 'code' ? [part.first, part.last] : [];

      return [part.kind, ...ends.flatMap(({ page, line, offset }) => [page, line, offset])];
    })
    .join(' ');

export const lineJump = ({
  signal,
  node,
  laid,
  documents,
  gaps,
  cache,
  diffOf,
  spot,
  move,
  screen,
  layout,
  rowHeight,
  list,
  hidden,
  late,
  open,
  selected,
  clearSelection,
  selectLines,
  cancelSwap,
  settleLine,
}: Context): LineJump => {
  const left: Left[] = [];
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
    move.pick(index, { side, line });

    screen.draw();
    settleLine();
  };

  const endsOf = (index: number, { side, line, to }: Aim) => {
    const own = stretches(index);
    const first = to === undefined ? undefined : closestCode(own, side, line);
    const last = to === undefined ? undefined : closestCode(own, side, to);

    return first && last && { first, last };
  };

  const selectAt = (index: number, aim: Aim) => {
    const ends = endsOf(index, aim);

    if (ends) {
      selectLines(ends.first, ends.last);
    }
  };

  /** The last line of a version. A page can have only lines of the other one. */
  const lastLineIn = async (
    pages: readonly Block[],
    side: Side,
  ): Promise<Pick<Place, 'page' | 'line'> | undefined> => {
    const block = pages.at(-1);

    if (!block) {
      return undefined;
    }

    const rows = readRows(diffOf(block, await cache.load(block.page)), layout());
    const { length } = linesOn(rows, side);

    return length > 0
      ? { page: block.page, line: length - 1 }
      : lastLineIn(pages.slice(0, -1), side);
  };

  /** Ends the selection at the last line, because a page can have fewer lines than rows. */
  const trimEnd = async (index: number, aim: Aim, isHere: () => boolean) => {
    const { first, last } = endsOf(index, aim) ?? {};

    if (!first || !last) {
      return;
    }

    const code = laid.plan.blocks.filter((block) => block.index === index && block.page >= 0);
    const drawn = code.filter(({ rows }) => rows !== undefined);
    const pages = drawn.map(({ page }) => page);
    const end = await lastLineIn(drawn.slice(0, pages.indexOf(last.page) + 1), aim.side);

    if (end && isBefore(end, last, pages) && isHere()) {
      const start = isBefore(end, first, pages) ? { ...first, ...end } : first;

      selectLines(start, { ...last, ...end });
    }
  };

  /** Opens the hidden code that a line is in. */
  const openAround = (index: number, { side, line }: Spot) => {
    const { block } = blockWith(stretches(index), side, line) ?? {};

    if (block?.gap !== undefined && block.rows === undefined) {
      hidden.openGap(index, block.gap, 'all');
    }
  };

  /** Opens all hidden code from the first line to the last one. */
  const openLines = (index: number, { side, line, to = line }: Aim) => {
    const isWithin = (stretch: { readonly left: number; readonly right: number }) =>
      stretch[side] > line && stretch[side] < to;

    const between = stretches(index).filter(isWithin);

    for (const number of [line, ...between.map((stretch) => stretch[side]), to]) {
      openAround(index, { side, line: number });
    }
  };

  /** Whether the line itself is there, and not only code close to it. */
  const hasLine = (index: number, { side, line }: Spot) => {
    const own = stretches(index);
    const place = closestCode(own, side, line);

    return place !== undefined && numberOf(own, place) === line;
  };

  /**
   * The hidden code at the end of a file opens only once its length is known. Says whether the reader
   * was still there then.
   */
  const openEnd = async (index: number, aim: Aim, isHere: () => boolean) => {
    const wasThere = hasLine(index, aim);

    await waitWhile(() => isHere() && gaps.awaitsEnd(index), signal);

    if (!isHere()) {
      return false;
    }

    late.show();
    openLines(index, aim);

    // The reader can have scrolled since, so go only to a line that was not there before.
    if (!wasThere) {
      goTo(index, aim);
    }

    selectAt(index, aim);

    return true;
  };

  /** Does what has to wait for more of the file. */
  const finish = async (index: number, aim: Aim, jump: number) => {
    let selection = nameSelection(selected());

    // A reader who went on, or selected something else, must not be brought back.
    const isHere = () => {
      const isLatest = !signal.aborted && jump === jumps;
      const isInFile = (spot.chosen?.index ?? spot.current) === index;

      return isLatest && isInFile && nameSelection(selected()) === selection;
    };

    if (gaps.awaitsEnd(index)) {
      const stayed = await openEnd(index, aim, isHere);

      if (!stayed) {
        return;
      }

      selection = nameSelection(selected());
    }

    await trimEnd(index, aim, isHere);
  };

  return {
    toLine(index, aim): void {
      const { side, line, opens = false } = aim;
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

      if (opens) {
        openLines(index, aim);
      }

      goTo(index, aim);
      selectAt(index, aim);

      if (opens) {
        finish(index, aim, jump).catch(reportError);
      }
    },
    remember(): void {
      spot.checkChosen();

      const place = list.placeAtTop();
      const chosen = spot.chosen && Struct.pick(spot.chosen, ['index', 'change']);

      left.push({ place, chosen });
    },
    goBack(): void {
      const last = left.pop();

      jumps++;

      if (last) {
        const { place } = last;

        // A filter can have taken the file out of the diff since.
        const chosen =
          last.chosen && laid.plan.starts.has(last.chosen.index) ? last.chosen : undefined;

        clearSelection();
        cancelSwap();
        spot.chosen = undefined;
        spot.held = undefined;
        spot.lost = undefined;
        spot.returnTo(place.anchor, place.delta);

        if (chosen) {
          const { scrollTop: scroll, clientHeight: viewport } = node;

          spot.chosen = { ...chosen, settling: false, scroll, viewport };
        }

        screen.draw();

        if (chosen) {
          move.pick(chosen.index);
        }
      }
    },
  };
};
