import type { LaidOut } from '../layout/laidOut.ts';
import type { Spot } from '../layout/place.ts';
import type { StopList } from '../layout/stopList.ts';
import { isPending } from '../layout/stops.ts';
import type { Search } from '../matchMarks.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import type { Change, Chosen, CurrentStop, Marked } from '../partMarks/currentStop.ts';
import type { Announcing } from './announcing.ts';
import type { ReadingSpot } from './readingSpot.ts';
import type { Scroller } from './scroller.ts';
import type { Settling } from './settling.ts';

interface Context {
  /** The file and change that the reader went to in an older version of the review. */
  readonly older: { readonly picked: number | undefined; readonly change: Change | undefined };
  readonly node: HTMLElement;
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly spot: ReadingSpot;
  readonly scroller: Pick<Scroller, 'maximum' | 'scrollPosition' | 'seek' | 'viewHeight'>;
  readonly stops: Pick<StopList, 'all' | 'firstIn' | 'numberOf'>;
  readonly marks: { readonly pair: () => void };
  readonly reading: Pick<
    CurrentStop,
    | 'chosen'
    | 'depthOnScreen'
    | 'forget'
    | 'fromScreen'
    | 'isBelowScreen'
    | 'isPartlyShown'
    | 'isWhole'
    | 'match'
    | 'now'
    | 'topFor'
  >;
  readonly announcing: Announcing;
  readonly screen: Pick<ReviewDrawing, 'draw' | 'followEnd' | 'forget'>;
  readonly cancelSwap: () => void;
  readonly settling: Pick<Settling, 'settle'>;
  readonly clearSelection: () => void;
  readonly report: {
    readonly turned: (index: number) => void;
    readonly passed: (index: number, direction: 1 | -1) => void;
  };
}

/** Goes to files, changes and matches. */
export interface Moving {
  readonly visit: (index: number) => void;
  /** Makes a file the current one without going there, or tells which line was gone to. */
  readonly pick: (index: number, aim?: Spot) => void;
  /** Goes on from the file and change of the older version, unless the reader went elsewhere. */
  readonly pickAgain: () => void;
  /** Goes to a change of the file, or only makes it the current one. */
  readonly toChange: (index: number, change: number, go: boolean) => void;
  /**
   * Goes on from what was just marked to another change of the file. It scrolls only as far as it has
   * to, so that the reader sees the mark.
   */
  readonly pastMarked: (index: number, marked: Marked, change: number) => void;
  /** Goes to the first or last change of a file, or to its start when it has none. */
  readonly enter: (index: number, change: 'first' | 'last') => void;
  /** Goes to the current match, or to the goal, which is in this file. */
  readonly toMatch: (index: number, goal?: Search) => void;
  /** Ends a search without a scroll. The reader stays at the line and the change of its match. */
  readonly leaveMatch: (line?: Search['lines'][number]) => void;
  /**
   * Goes to the next change (1) or the previous one (-1), from the highlighted one. It scrolls only
   * as far as it has to.
   */
  readonly step: (direction: 1 | -1) => void;
  /** Puts the current match or the highlighted change in the middle of the screen. */
  readonly center: () => void;
  /** Scrolls half a page. The current change stays the same while a part of it is on screen. */
  readonly half: (direction: 1 | -1) => void;
  /** Goes to the end of the review (1) or its start (-1). */
  readonly toEnd: (direction: 1 | -1) => void;
  /** Marks the current file. When it is off screen, the reader has to see it first. */
  readonly pressFile: () => void;
}

export const moving = ({
  older,
  node,
  laid,
  spot,
  scroller: { maximum, scrollPosition, seek, viewHeight },
  stops,
  marks,
  reading,
  announcing,
  screen: { draw, followEnd, forget },
  cancelSwap,
  settling: { settle },
  clearSelection,
  report,
}: Context): Moving => {
  const isListed = (index: number) => laid.plan.starts.has(index);
  const here = () => ({ scroll: node.scrollTop, viewport: node.clientHeight });

  /** Whether the reader went to the first or last change of a file. */
  const isAt = (end: 'first' | 'last') => {
    const change = spot.chosen?.change;
    const isFirst = change === 0 || change === 'first';

    return end === 'first' ? isFirst : change === 'last';
  };

  /** Whether the next change that way is in a preview that still loads. */
  const isUnknown = (direction: 1 | -1) => {
    const { chosen } = spot;
    const farEnd = direction > 0 ? 'last' : 'first';

    if (chosen?.change === undefined || isAt(farEnd)) {
      return false;
    }

    // Until it has loaded, a preview has one stop, and none for its later changes.
    const first = stops.all()[stops.firstIn(chosen.index)];

    return first?.block.index === chosen.index && isPending(first);
  };

  const choose = (
    picked: Pick<Chosen, 'index' | 'change' | 'marked' | 'match' | 'goal' | 'depth'>,
  ) => {
    cancelSwap();
    forget();
    spot.lost = undefined;
    spot.chosen = { ...picked, settling: true, ...here() };

    seek(reading.topFor(picked.index));
    draw();
  };

  const visit = (index: number) => {
    // A pick can arrive together with a filter that leaves its file out.
    if (isListed(index)) {
      // With a selection left behind, nobody could tell what Space marks.
      clearSelection();
      choose({ index });
    }
  };

  /** The place of the next change or the previous one, from the highlighted one. */
  const placeFrom = (direction: 1 | -1) => {
    const all = stops.all();
    const fromScreen = reading.fromScreen(direction);
    const chosen = reading.chosen();

    if (chosen) {
      // K inside a long change goes to its start first.
      // A preview that still loads has one stop for all its changes, so it has no start to go to.
      const isInside = direction < 0 && !isPending(chosen) && chosen === all[fromScreen];

      return isInside ? fromScreen : all.indexOf(chosen) + direction;
    }

    const marked = reading.now();

    if (!marked) {
      return fromScreen;
    }

    const place = all.indexOf(marked);
    const isUnseen = isPending(marked) || reading.isBelowScreen(marked);

    // Going on would pass by changes that the reader has not seen.
    if (direction > 0 && isUnseen) {
      return place;
    }

    const startsAbove = place < reading.fromScreen(1);

    return startsAbove ? fromScreen : place + direction;
  };

  return {
    visit,
    pick(index, aim): void {
      spot.checkChosen();

      if (!isListed(index)) {
        return;
      }

      if (spot.chosen?.index !== index) {
        spot.chosen = { index, settling: false, ...here(), ...(aim && { aim }) };
      }

      announcing.tellChange();
      announcing.tellFile(index);
    },
    pickAgain(): void {
      const { picked, change } = older;

      if (picked === undefined || !isListed(picked) || spot.chosen) {
        return;
      }

      // A change that is not known yet would be marked without going there.
      const known = typeof change === 'number' ? { change } : {};

      spot.chosen = { index: picked, ...known, settling: false, ...here() };
      announcing.passOver();
      announcing.tellChange();
      announcing.tellFile(picked);
    },
    toChange(index, change, go): void {
      if (go) {
        choose({ index, change });
        settle();

        return;
      }

      spot.chosen = { index, change, settling: false, ...here() };
      announcing.passOver();
      announcing.tellChange();
    },
    pastMarked(index, marked, change): void {
      if (reading.isWhole({ index, change })) {
        spot.chosen = { index, change, marked, settling: false, ...here() };
        announcing.tellChange();
        announcing.tellFile(index);
      } else {
        choose({ index, change, marked });
        settle();
      }
    },
    enter(index, change): void {
      if (isListed(index)) {
        clearSelection();
        choose({ index, change });
        settle();
      }
    },
    toMatch(index, goal): void {
      clearSelection();
      choose({ index, match: 'found', ...(goal && { goal }) });
      settle();
    },
    leaveMatch(line): void {
      const { chosen } = spot;

      if (!chosen?.match) {
        return;
      }

      const stop = reading.match();

      spot.stopSettling();
      delete chosen.match;

      // The changes of a preview that still loads are not known yet.
      if (stop && !isPending(stop)) {
        chosen.change = stops.numberOf(stop);
        announcing.passOver();
      }

      // A changed row of a document has no line to find it by.
      const isInDocument = stop !== undefined && stop.block.rows === undefined;

      if (line && !chosen.goal && !isInDocument) {
        chosen.aim = { side: line.kind === 'removed' ? 'left' : 'right', line: line.line };
      }
    },
    step(direction): void {
      clearSelection();
      // A page that is about to be drawn can already say where the next change starts.
      marks.pair();
      spot.checkChosen();

      if (!reading.chosen()) {
        // A scroll just before it can have made another file the current one.
        draw();
      }

      const end = direction > 0 ? 'first' : 'last';

      // Going on would pass by changes that are not known yet.
      if (isUnknown(direction)) {
        return;
      }

      const place = placeFrom(direction);
      const stop = stops.all()[place];

      if (stop) {
        const { index } = stop.block;
        const change = isPending(stop) ? end : place - stops.firstIn(index);

        choose({ index, change, depth: reading.depthOnScreen(stop) });
        settle();
      } else {
        report.passed(spot.active(), direction);
      }
    },
    center(): void {
      marks.pair();
      spot.checkChosen();

      if (!reading.chosen()) {
        // A scroll just before it can have made another change the current one.
        draw();
      }

      const { index: file, change, match, goal } = spot.chosen ?? {};
      const stop = reading.now();

      if (file !== undefined && match) {
        choose({ index: file, match, ...(goal && { goal }), depth: 'center' });
        settle();
      } else if (stop) {
        const known = isPending(stop) ? (change ?? 'first') : stops.numberOf(stop);

        choose({ index: stop.block.index, change: known, depth: 'center' });
        settle();
      }
    },
    half(direction): void {
      cancelSwap();
      spot.checkChosen();

      const stop = reading.now();
      const top = scrollPosition() + (direction * viewHeight()) / 2;
      const canScroll = maximum() > 0;
      const reachesEnd = canScroll && direction > 0 && top >= maximum();

      spot.letGo();
      forget();
      seek(Math.min(maximum(), Math.max(0, top)));

      const isSeen = stop !== undefined && !isPending(stop) && reading.isPartlyShown(stop);

      if (isSeen && !reachesEnd) {
        const { index } = stop.block;

        spot.chosen = { index, change: stops.numberOf(stop), settling: false, ...here() };
      }

      draw();
    },
    toEnd(direction): void {
      clearSelection();
      cancelSwap();
      spot.letGo();
      reading.forget();
      forget();

      const end = direction > 0 ? maximum() : 0;

      seek(end);

      if (direction > 0) {
        followEnd();
      }

      draw();
    },
    pressFile(): void {
      if (announcing.isHeldBack()) {
        return;
      }

      spot.checkChosen();
      // A scroll just before it can have made another file the current one.
      draw();

      const index = spot.active();

      if (index === spot.current || spot.isBelow(index)) {
        report.turned(index);
      } else {
        visit(index);
      }
    },
  };
};
