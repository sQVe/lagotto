import type { Layout } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import { firstStop, isPending } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { depthIn, placeOf } from '../matchMarks.ts';
import type { MatchMarks, Search } from '../matchMarks.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PartMarks } from './partMarks.ts';

/** One of the changes of a file, or its first or last one once its preview has loaded. */
export type Change = number | 'first' | 'last';

/** What the reader went to, until they scroll away from it. */
export interface Chosen {
  index: number;
  change?: Change;
  /** The line jumped to, which another layout can join with the change above it. */
  line?: number;
  /** It is the current match, and whether a long line was panned to show it. */
  match?: 'found' | 'panned';
  /** The place to go to when that is not the current match. */
  goal?: Search;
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
  /** The place of the first change below the top of the screen, or of the last one above it. */
  readonly fromScreen: (direction: number) => number;
  readonly isBelowScreen: (stop: Stop) => boolean;
  readonly matchPlace: () => ReturnType<typeof placeOf>;
  /** Where to scroll for a file, or for what was chosen in it. */
  readonly topFor: (index: number) => number;
}

/** How many changes from the top of the screen to look at for one that is not viewed. */
const mostShown = 40;

/** The room above a change, for the lines that come before it. */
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
}: Context): CurrentStop => {
  const chosenStop = (): Stop | undefined => {
    const target = chosen();

    if (target?.change === undefined) {
      return undefined;
    }

    const { index, change } = target;
    const all = stops.all();
    const first = stops.firstIn(index);

    if (typeof change === 'number') {
      const stop = all[first + change];

      return stop?.block.index === index ? stop : undefined;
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

  const topOf = (stop: Stop) => stop.block.top + depthOf(stop);

  /** Where to scroll for a change. The start of a file has no lines of its own above it. */
  const landingOf = (stop: Stop) =>
    Math.max(startOf(stop.block.index), topOf(stop) - leadLines * rowHeight());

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

    return stop ? landingOf(stop) : startOf(index);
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

  return {
    chosen: chosenStop,
    match: matchStop,
    now,
    fromScreen,
    isBelowScreen,
    matchPlace,
    topFor,
  };
};
