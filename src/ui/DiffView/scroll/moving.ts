import type { LaidOut } from '../layout/laidOut.ts';
import type { StopList } from '../layout/stopList.ts';
import { isPending } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import type { Search } from '../matchMarks.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import type { Change, CurrentStop } from '../partMarks/currentStop.ts';
import type { Announcing } from './announcing.ts';
import type { ReadingSpot } from './readingSpot.ts';
import type { Scroller } from './scroller.ts';
import type { Settling } from './settling.ts';

interface Context {
  readonly node: HTMLElement;
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly spot: ReadingSpot;
  readonly scroller: Pick<Scroller, 'seek'>;
  readonly stops: Pick<StopList, 'all' | 'firstIn' | 'numberOf'>;
  readonly reading: Pick<CurrentStop, 'chosen' | 'fromScreen' | 'match' | 'topFor'>;
  readonly announcing: Announcing;
  readonly screen: Pick<ReviewDrawing, 'draw' | 'forget'>;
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
  /** Makes a file the current one without going there. */
  readonly pick: (index: number) => void;
  /** Goes to a change of the file, or only makes it the current one. */
  readonly toChange: (index: number, change: number, go: boolean) => void;
  /** Goes to the first or last change of a file, or to its start when it has none. */
  readonly enter: (index: number, change: 'first' | 'last') => void;
  /** Goes to the current match, or to the goal, which is in this file. */
  readonly toMatch: (index: number, goal?: Search) => void;
  /** Ends a search without a scroll. The change with its match stays the current one. */
  readonly leaveMatch: () => void;
  /** Goes to the next change (1) or the previous one (-1), from the last one or from the screen. */
  readonly step: (direction: 1 | -1) => void;
  /** Marks the current file. When it is off screen, the reader has to see it first. */
  readonly pressFile: () => void;
}

export const moving = ({
  node,
  laid,
  spot,
  scroller: { seek },
  stops,
  reading,
  announcing,
  screen: { draw, forget },
  cancelSwap,
  settling: { settle },
  clearSelection,
  report,
}: Context): Moving => {
  const isListed = (index: number) => laid.plan.starts.has(index);
  const here = () => ({ scroll: node.scrollTop, viewport: node.clientHeight });

  const choose = (picked: { index: number; change?: Change; match?: 'found'; goal?: Search }) => {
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

  /** The place of the next change or the previous one, from the last one or from the screen. */
  const placeFrom = (last: Stop | undefined, direction: 1 | -1) => {
    const all = stops.all();
    const fromScreen = reading.fromScreen(direction);
    // K inside a long change goes to its start first.
    // A preview that still loads has one stop for all its changes, so it has no start to go to.
    const hasStart = last !== undefined && !isPending(last);
    const isInside = hasStart && direction < 0 && last === all[fromScreen];

    return last && !isInside ? all.indexOf(last) + direction : fromScreen;
  };

  return {
    visit,
    pick(index): void {
      spot.checkChosen();

      if (!isListed(index)) {
        return;
      }

      if (spot.chosen?.index !== index) {
        spot.chosen = { index, settling: false, ...here() };
      }

      announcing.tellChange();
      announcing.tellFile(index);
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
    enter(index, change): void {
      if (isListed(index)) {
        clearSelection();
        choose({ index, change });
        settle();
      }
    },
    toMatch(index, goal): void {
      choose({ index, match: 'found', ...(goal && { goal }) });
      settle();
    },
    leaveMatch(): void {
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
    },
    step(direction): void {
      clearSelection();
      spot.checkChosen();

      const all = stops.all();
      const last = reading.chosen();
      const end = direction > 0 ? 'first' : 'last';

      // Its other changes are not known yet, and going on would pass them by.
      if (last && isPending(last) && spot.chosen?.change === end) {
        return;
      }

      const place = placeFrom(last, direction);
      const stop = all[place];

      if (stop) {
        const { index } = stop.block;
        const change = isPending(stop) ? end : place - stops.firstIn(index);

        choose({ index, change });
        settle();
      } else {
        report.passed(spot.chosen?.index ?? spot.current, direction);
      }
    },
    pressFile(): void {
      if (announcing.isHeldBack()) {
        return;
      }

      spot.checkChosen();
      // A scroll just before it can have made another file the current one.
      draw();

      const index = spot.chosen?.index ?? spot.current;

      if (index === spot.current || spot.isBelow(index)) {
        report.turned(index);
      } else {
        visit(index);
      }
    },
  };
};
