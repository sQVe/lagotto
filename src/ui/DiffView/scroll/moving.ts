import type { LaidOut } from '../layout/laidOut.ts';
import type { StopList } from '../layout/stopList.ts';
import { isPending } from '../layout/stops.ts';
import type { Search } from '../matchMarks.ts';
import type { ReviewDrawing } from '../pages/reviewDrawing.ts';
import type { Change, CurrentStop } from '../partMarks/currentStop.ts';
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
  readonly scroller: Pick<Scroller, 'seek'>;
  readonly stops: Pick<StopList, 'all' | 'firstIn'>;
  readonly reading: Pick<CurrentStop, 'chosen' | 'fromScreen' | 'topFor'>;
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
  /** Goes on from the file and change of the older version, unless the reader went elsewhere. */
  readonly pickAgain: () => void;
  /** Goes to a change of the file, or only makes it the current one. */
  readonly toChange: (index: number, change: number, go: boolean) => void;
  /** Goes to the first or last change of a file, or to its start when it has none. */
  readonly enter: (index: number, change: 'first' | 'last') => void;
  /** Goes to the current match, or to the goal, which is in this file. */
  readonly toMatch: (index: number, goal?: Search) => void;
  /** Goes to the next change (1) or the previous one (-1), from the last one or from the screen. */
  readonly step: (direction: 1 | -1) => void;
  /** Marks the current file. When it is off screen, the reader has to see it first. */
  readonly pressFile: () => void;
}

export const moving = ({
  older,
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
    step(direction): void {
      clearSelection();
      spot.checkChosen();

      const all = stops.all();
      const last = reading.chosen();
      const end = direction > 0 ? 'first' : 'last';

      // Going on would pass by changes that are not known yet.
      if (isUnknown(direction)) {
        return;
      }

      const place = last ? all.indexOf(last) + direction : reading.fromScreen(direction);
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
