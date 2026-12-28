import type { Layout, Spot } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import { firstStop, isPending } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { depthIn, placeOf } from '../matchMarks.ts';
import type { MatchMarks, Search } from '../matchMarks.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PartMarks, PickedLines } from './partMarks.ts';

/** One of the changes of a file, or its first or last one once its preview has loaded. */
export type Change = number | 'first' | 'last';

/** What Space marked just before it went on to another change of the file. */
export interface Marked {
  readonly change: number;
  /** The lines that were selected, when those were marked instead of the whole change. */
  readonly lines?: Pick<PickedLines, 'first' | 'last'> | undefined;
  /**
   * How far the last marked line is from the top of the screen, once the marked part does not fit.
   * It only gets less, so that new heights never scroll back up.
   */
  left?: number;
}

/** What the reader went to, until they scroll away from it. */
export interface Chosen {
  index: number;
  change?: Change;
  /** Stays on screen, or at least its end, when this change fits below it. */
  marked?: Marked;
  /** The line jumped to, which another layout can join with the change above it. */
  line?: number;
  /** It is the current match, and whether a long line was panned to show it. */
  match?: 'found' | 'panned';
  /** The place to go to when that is not the current match. */
  goal?: Search;
  /** The line that something outside the diff led to. */
  aim?: Spot;
  /** How far below the top the header stays, when it does not go to the top. */
  below?: number;
  settling: boolean;
  scroll: number;
  viewport: number;
}

interface Context {
  readonly stops: StopList;
  readonly mounted: MountedBlocks;
  readonly blocks: () => readonly Block[];
  readonly startOf: (index: number) => number;
  readonly layout: () => Layout;
  readonly chosen: () => Chosen | undefined;
  /** The file at the top of the screen. */
  readonly current: () => number;
  /** The search, or the one place in `goal`, that the current match is from. */
  readonly searching: () => Search | undefined;
  readonly rangeIn: MatchMarks['rangeIn'];
  readonly depthOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  readonly rowHeight: () => number;
  readonly scrollPosition: () => number;
  readonly viewHeight: () => number;
  readonly isStopViewed: PartMarks['isStopViewed'];
  readonly endOf: PartMarks['endOf'];
  /** Whether the code on screen is drawn, because until then its height is a guess. */
  readonly isDrawn: () => boolean;
}

/** Knows which change the reader is at, and where to scroll for it. */
export interface CurrentStop {
  /** The change last jumped to. A preview can turn out to have none, so then the search goes on. */
  readonly chosen: () => Stop | undefined;
  /** The change that the current match is in. */
  readonly match: () => Stop | undefined;
  /**
   * The highlighted change, which Space marks and J and K go on from: the one last jumped to, or the
   * first on screen that is left.
   */
  readonly now: () => Stop | undefined;
  /** That change, when some of it is on screen. */
  readonly here: () => Stop | undefined;
  /** The place of the first change below the top of the screen, or of the last one above it. */
  readonly fromScreen: (direction: number) => number;
  readonly isBelowScreen: (stop: Stop) => boolean;
  /** Whether some of a change is on screen, below the file header at the top. */
  readonly isPartlyShown: (stop: Stop) => boolean;
  readonly matchPlace: () => ReturnType<typeof placeOf>;
  /** Whether all of a change is drawn and on screen, with some lines below it. */
  readonly isWhole: (picked: Pick<Chosen, 'index' | 'change'>) => boolean;
  /** Where to scroll for a file, or for what was chosen in it. */
  readonly topFor: (index: number) => number;
}

/** How many changes from the top of the screen to look at for one that is not viewed. */
const mostShown = 40;

/** The room around a change, for the lines that come before and after it. */
export const leadLines = 3;

export const currentStop = ({
  stops,
  mounted,
  blocks,
  startOf,
  layout,
  chosen,
  current,
  searching,
  rangeIn,
  depthOf,
  rowHeight,
  scrollPosition,
  viewHeight,
  isStopViewed,
  endOf,
  isDrawn,
}: Context): CurrentStop => {
  const stopAt = (index: number, change: number) => {
    const stop = stops.all()[stops.firstIn(index) + change];

    return stop?.block.index === index ? stop : undefined;
  };

  const chosenStop = (): Stop | undefined => {
    const target = chosen();

    if (target?.change === undefined) {
      return undefined;
    }

    const { index, change } = target;
    const all = stops.all();
    const first = stops.firstIn(index);

    if (typeof change === 'number') {
      return stopAt(index, change);
    }

    const start = startOf(index);
    const nextFile = firstStop(all, ({ block }) => startOf(block.index) <= start);
    const place = change === 'first' ? first : nextFile - 1;
    const stop = all[place];

    if (stop) {
      target.index = stop.block.index;

      if (!isPending(stop)) {
        target.change = place - stops.firstIn(target.index);
      }
    }

    return stop;
  };

  const topOf = (stop: Pick<Stop, 'block' | 'row'>) => stop.block.top + depthOf(stop);

  /** Where to scroll for a change. The start of a file has no lines of its own above it. */
  const landingOf = (stop: Stop) =>
    Math.max(startOf(stop.block.index), topOf(stop) - leadLines * rowHeight());

  /** The same place in the plan drawn now. */
  const placeNow = ({ block, row }: Pick<Stop, 'block' | 'row'>) => {
    const now = blocks().find((other) => blockKey(other) === blockKey(block));

    return now && { block: now, row };
  };

  const bottomOf = ({ block, row }: Pick<Stop, 'block' | 'row'>) => {
    const isLast = block.rows === undefined || row + 1 >= block.rows;

    return block.top + (isLast ? block.height : depthOf({ block, row: row + 1 }));
  };

  /** Where a marked line or block ends. A comment below a line does not count, as it shows no mark. */
  const markEnd = (place: Pick<Stop, 'block' | 'row'>) => {
    const notes = mounted.get(blockKey(place.block))?.slot?.notes ?? [];

    const firstRow = topOf(place) + rowHeight();

    // Until the line below is measured, its place is a guess that can be too high up.
    return notes.length > 0 ? firstRow : Math.max(firstRow, bottomOf(place));
  };

  /** Where to scroll to show all of a change, with the end of the marked part above it. */
  const landingBelowEnd = (stop: Stop, room: number, above: Stop, marked: Marked) => {
    const { first = above, last } = marked.lines ?? {};
    const start = placeNow(first);
    const line = last ? placeNow(last) : endOf(above);

    if (!line) {
      return undefined;
    }

    const end = markEnd(line);
    const left = Math.min(end - room + viewHeight(), marked.left ?? Infinity);
    const height = start ? end - topOf(start) : Infinity;
    const landing = end - left;

    // With less of it on screen, nobody would notice the mark.
    const isNoticed = left >= Math.min(height, leadLines * rowHeight()) && left <= viewHeight();

    if (!isNoticed || topOf(stop) < landing) {
      return undefined;
    }

    // Until it is drawn there, a height is a guess. One too high would scroll too far for good.
    if (Math.abs(landing - scrollPosition()) < 1 && isDrawn()) {
      marked.left = left;
    }

    return landing;
  };

  /** Where the room below a change ends. Below the end of the review there is nothing to show. */
  const roomBelow = (place: Pick<Stop, 'block' | 'row'>) => {
    const last = blocks().at(-1) ?? place.block;

    return Math.min(bottomOf(place) + leadLines * rowHeight(), last.top + last.height);
  };

  /** Where to scroll to keep what was marked just before this change on screen. */
  const landingBelowMarked = (stop: Stop) => {
    const target = chosen();
    const { index, change, marked } = target ?? {};

    if (index === undefined || typeof change !== 'number' || marked === undefined) {
      return undefined;
    }

    const above = marked.change < change ? stopAt(index, marked.change) : undefined;
    const end = above && endOf(stop);

    if (end) {
      const room = roomBelow(end);
      const top = landingOf(above);
      const fits = marked.left === undefined && room <= top + viewHeight();
      const landing = fits ? top : landingBelowEnd(stop, room, above, marked);

      if (landing !== undefined) {
        return landing;
      }
    }

    // A page that loads later must not scroll back up.
    delete target?.marked;

    return undefined;
  };

  const matchPlace = () => {
    const search = chosen()?.match && searching();

    return search ? placeOf(search, blocks(), layout()) : undefined;
  };

  const matchTop = () => {
    const place = matchPlace();

    if (!place) {
      return undefined;
    }

    const { block } = place;
    const item = mounted.get(blockKey(block));
    const range = item && rangeIn(item.element);
    const guess = block.rows === undefined ? 0 : depthOf(place);
    const depth = range ? depthIn(range, item.element) : guess;

    return Math.max(startOf(block.index), block.top + depth - leadLines * rowHeight());
  };

  const topFor = (index: number) => {
    const below = chosen()?.below;

    if (below !== undefined) {
      return startOf(index) - below;
    }

    const match = matchTop();

    if (match !== undefined) {
      return match;
    }

    const stop = chosenStop();

    return stop ? (landingBelowMarked(stop) ?? landingOf(stop)) : startOf(index);
  };

  const fromScreen = (direction: number) => {
    const target = chosen();
    // A picked file near the end can start further down than the top of the screen.
    const start = target ? startOf(target.index) : 0;
    const top = Math.max(scrollPosition(), start);
    const below = firstStop(stops.all(), (stop) => topOf(stop) < top - 1);

    return direction > 0 ? below : below - 1;
  };

  const isBelowScreen = (stop: Stop) => topOf(stop) - scrollPosition() >= viewHeight();

  const isShown = (stop: Stop) => topOf(stop) - scrollPosition() >= -1 && !isBelowScreen(stop);

  const isPartlyShown = (stop: Stop) => {
    const end = bottomOf(endOf(stop) ?? stop);

    return !isBelowScreen(stop) && end > scrollPosition();
  };

  const isWhole = ({ index, change }: Pick<Chosen, 'index' | 'change'>) => {
    const stop = typeof change === 'number' ? stopAt(index, change) : undefined;
    const end = stop && endOf(stop);

    if (!end || topOf(stop) < scrollPosition() - 1) {
      return false;
    }

    return roomBelow(end) <= scrollPosition() + viewHeight() + 1 && isDrawn();
  };

  const matchStop = (): Stop | undefined => {
    const search = searching();
    const line = search?.lines[search.row];
    const place = matchPlace();
    const stop = place && line?.kind !== 'unchanged' ? stops.at(place) : undefined;

    return stop?.block.index === line?.file ? stop : undefined;
  };

  const now = (): Stop | undefined => {
    const jumped = chosenStop() ?? matchStop();

    if (jumped) {
      return jumped;
    }

    const index = chosen()?.index ?? current();
    const all = stops.all();
    const first = all[stops.firstIn(index)];
    const below = fromScreen(1);
    const next = all[below];

    if (next?.block.index === index && isShown(next)) {
      // Otherwise Space would take back a mark that the reader did not point at.
      const left = all.slice(below, below + mostShown).find((stop) => !isStopViewed(stop));

      return left?.block.index === index && isShown(left) ? left : next;
    }

    const above = all[below - 1];

    // A long change can start above the screen.
    return [above, next, first].find((stop) => stop?.block.index === index);
  };

  const here = () => {
    const stop = now();

    return stop && isPartlyShown(stop) ? stop : undefined;
  };

  return {
    chosen: chosenStop,
    match: matchStop,
    now,
    here,
    fromScreen,
    isBelowScreen,
    isPartlyShown,
    matchPlace,
    isWhole,
    topFor,
  };
};
