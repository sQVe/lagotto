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
  /**
   * How far below the top of the screen the change or match is, where it stays if it fits there.
   * For the change of a preview that still loads, it is that of the start of its file. Until the
   * height of a change is known, 'center' keeps looking for the middle of the screen.
   */
  depth?: number | 'center';
  /** The lines jumped to, which another layout can join with the change above them. */
  line?: Pick<Stop, 'line' | 'removed'>;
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
  /** The file that the reader chose or has scrolled to. */
  readonly active: () => number;
  /** The search, or the one place in `goal`, that the current match is from. */
  readonly searching: () => Search | undefined;
  readonly rangeIn: MatchMarks['rangeIn'];
  readonly depthOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  /** How far below the top of its block a row ends, without the comment below it. */
  readonly bottomOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  /** The same with the comments below it, where the columns are not level. */
  readonly noteEndOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  /** Whether no row starts above an earlier one. */
  readonly isLevel: () => boolean;
  readonly rowHeight: () => number;
  readonly scrollPosition: () => number;
  readonly viewHeight: () => number;
  readonly isStopViewed: PartMarks['isStopViewed'];
  readonly endOf: PartMarks['endOf'];
  /** Whether the code on screen is drawn, because until then its height is a guess. */
  readonly isDrawn: () => boolean;
  /** Whether pages are being drawn, when the places on screen are not measured yet. */
  readonly isDrawing: () => boolean;
  readonly spot: {
    /** Whether how far the reader scrolled says which file is the active one. */
    readonly isInLastScreen: boolean;
    /** Whether the last scroll there got to another file. */
    readonly isAtNewFile: boolean;
  };
}

/** Knows which change the reader is at, and where to scroll for it. */
export interface CurrentStop {
  /** The change last jumped to. A preview can turn out to have none, so then the search goes on. */
  readonly chosen: () => Stop | undefined;
  /** The change that the current match is in. */
  readonly match: () => Stop | undefined;
  /**
   * The highlighted change, which Space marks and J and K go on from: the one last jumped to. After
   * a scroll it stays the same while half of it is on screen, and then it is the first there that
   * is left.
   */
  readonly now: () => Stop | undefined;
  /** Lets go of the highlighted change, because the reader goes to an end of the review. */
  readonly forget: () => void;
  /** That change, when some of it is on screen. */
  readonly here: () => Stop | undefined;
  /** The place of the first change below the top of the screen, or of the last one above it. */
  readonly fromScreen: (direction: number) => number;
  readonly isBelowScreen: (stop: Stop) => boolean;
  /** Whether some of a change is on screen, below the file header at the top. */
  readonly isPartlyShown: (stop: Stop) => boolean;
  readonly matchPlace: () => ReturnType<typeof placeOf>;
  /** How far below the top of the screen a change starts. It is negative above the screen. */
  readonly depthOnScreen: (stop: Stop) => number;
  /** Lets the change that J, K or Z Z went to stay where it is on screen now. */
  readonly keepDepth: () => void;
  /** Whether all of a change is drawn and on screen, with some lines below it. */
  readonly isWhole: (picked: Pick<Chosen, 'index' | 'change'>) => boolean;
  /** Where to scroll for a file, or for what was chosen in it. */
  readonly topFor: (index: number) => number;
}

/** The room around a change, for the lines that come before and after it. */
export const leadLines = 3;

/** The room that J and K keep around a change, when the screen is high enough. */
const linesAround = 8;

/** Whether the reader was led to a place in a file, where the change they were at does not count. */
const isLed = (picked: Chosen | undefined) =>
  picked?.settling === true || picked?.aim !== undefined;

export const currentStop = ({
  stops,
  mounted,
  blocks,
  startOf,
  layout,
  chosen,
  active,
  searching,
  rangeIn,
  depthOf,
  bottomOf,
  noteEndOf,
  isLevel,
  rowHeight,
  scrollPosition,
  viewHeight,
  isStopViewed,
  endOf,
  isDrawn,
  isDrawing,
  spot,
}: Context): CurrentStop => {
  /** The change that was the current one last. Another layout can give it another number. */
  let latest: { readonly change: number; readonly stop: Stop } | undefined;

  const stopAt = (index: number, change: number) => {
    const stop = stops.all()[stops.firstIn(index) + change];

    return stop?.block.index === index ? stop : undefined;
  };

  const topOf = (stop: Pick<Stop, 'block' | 'row'>) => stop.block.top + depthOf(stop);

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

        if (typeof target.depth === 'number') {
          target.depth += topOf(stop) - start;
        }
      }
    }

    return stop;
  };

  /** Where to scroll for a change. The start of a file has no lines of its own above it. */
  const landingOf = (stop: Stop) =>
    Math.max(startOf(stop.block.index), topOf(stop) - leadLines * rowHeight());

  /** The same place in the plan drawn now. */
  const placeNow = ({ block, row }: Pick<Stop, 'block' | 'row'>) => {
    const now = blocks().find((other) => blockKey(other) === blockKey(block));

    return now && { block: now, row };
  };

  /** Where a row ends, with the comment below it. */
  const rowEnd = ({ block, row }: Pick<Stop, 'block' | 'row'>) => {
    if (!isLevel() && block.rows !== undefined) {
      return block.top + noteEndOf({ block, row });
    }

    const isLast = block.rows === undefined || row + 1 >= block.rows;

    return block.top + (isLast ? block.height : depthOf({ block, row: row + 1 }));
  };

  /** Where a marked line or block ends. A comment below a line does not count, as it shows no mark. */
  const markEnd = (place: Pick<Stop, 'block' | 'row'>) => {
    const notes = mounted.get(blockKey(place.block))?.slot?.notes ?? [];

    const firstRow = topOf(place) + rowHeight();

    // Until the line below is measured, its place is a guess that can be too high up.
    return notes.length > 0 ? firstRow : Math.max(firstRow, rowEnd(place));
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

  /** Where the review ends. Below that there is nothing to show. */
  const reviewEnd = () => {
    const last = blocks().at(-1);

    return last ? last.top + last.height : 0;
  };

  /** Where the room below a change ends. */
  const roomBelow = (place: Pick<Stop, 'block' | 'row'>) =>
    Math.min(rowEnd(place) + leadLines * rowHeight(), reviewEnd());

  /** The last row of a change, unless one of its pages is not read yet. */
  const knownEnd = (stop: Stop) =>
    endOf(stop) ?? (stop.block.rows === undefined ? stop : undefined);

  /** Where a change ends, without its comment. */
  const bottomFor = (stop: Stop) => {
    // The height of a preview that still loads says nothing about its change.
    if (isPending(stop)) {
      return topOf(stop);
    }

    const end = knownEnd(stop);

    if (end) {
      return end.block.top + bottomOf(end);
    }

    // It ends before the next change, and in its own file.
    const next = stops.after(stop);
    const nextTop = next ? topOf(next) : Infinity;
    const last = blocks().findLast(({ index }) => index === stop.block.index) ?? stop.block;

    return Math.min(nextTop, last.top + last.height);
  };

  /** How far below the top of the screen something is in the middle of it. */
  const centered = (top: number, height: number) =>
    // Nothing is above the start of the review.
    Math.min(top, (viewHeight() - height) / 2);

  /** Where to scroll to show all of a change, as close as possible to where it has to be on screen. */
  const landingInView = (stop: Stop, wanted: number | 'center') => {
    const bottom = bottomFor(stop);
    const depth = wanted === 'center' ? centered(topOf(stop), bottom - topOf(stop)) : wanted;
    const spare = (viewHeight() - (bottom - topOf(stop))) / 2;
    const room = Math.min(spare, linesAround * rowHeight());

    if (room < 0) {
      return landingOf(stop);
    }

    const roomAtTop = Math.max(startOf(stop.block.index), topOf(stop) - room);
    const roomAtBottom = Math.min(bottom + room, reviewEnd()) - viewHeight();

    return Math.min(roomAtTop, Math.max(roomAtBottom, topOf(stop) - depth));
  };

  /** Whether a change fits on a screen. Where the columns are not level, it can start above it. */
  const fitsBelow = (stop: Stop, room: number, top: number) =>
    topOf(stop) >= top && room <= top + viewHeight();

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
      const fits = marked.left === undefined && fitsBelow(stop, room, top);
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

  /** Where the current match is, as far as its page says. */
  const topOfMatch = () => {
    const place = matchPlace();

    if (!place) {
      return undefined;
    }

    const { block } = place;
    const item = mounted.get(blockKey(block));
    const range = item && rangeIn(item.element);
    const guess = block.rows === undefined ? 0 : depthOf(place);
    const depth = range ? depthIn(range, item.element) : guess;

    // Without a range, all of a block in a document is the match.
    const isWholeBlock = !range && block.rows === undefined;

    return {
      top: block.top + depth,
      height: isWholeBlock ? block.height : rowHeight(),
      start: startOf(block.index),
    };
  };

  const matchTop = () => {
    const match = topOfMatch();
    const depth = chosen()?.depth;

    if (!match) {
      return undefined;
    }

    return depth === 'center' && match.height <= viewHeight()
      ? match.top - centered(match.top, match.height)
      : Math.max(match.start, match.top - leadLines * rowHeight());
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
    const depth = chosen()?.depth;
    const isKnown = stop !== undefined && !isPending(stop);

    // Nobody knows yet where the changes of a preview that still loads are.
    if (depth === 'center' && !isKnown) {
      return scrollPosition();
    }

    if (stop && depth !== undefined) {
      return landingInView(stop, depth);
    }

    return stop ? (landingBelowMarked(stop) ?? landingOf(stop)) : startOf(index);
  };

  /** The place in the list of the first change that starts at or below a place in the review. */
  const firstBelow = (top: number) => {
    const all = stops.all();

    if (isLevel()) {
      return firstStop(all, (stop) => topOf(stop) < top);
    }

    const start = firstStop(all, ({ block }) => block.top + block.height < top);
    const found = all.findIndex((stop, place) => place >= start && topOf(stop) >= top);

    return found === -1 ? all.length : found;
  };

  const fromScreen = (direction: number) => {
    // Near the end, the active file can start further down than the top of the screen.
    const top = Math.max(scrollPosition(), startOf(active()));
    const below = firstBelow(top - 1);

    return direction > 0 ? below : below - 1;
  };

  const depthOnScreen = (stop: Stop) => topOf(stop) - scrollPosition();

  const keepDepth = () => {
    const target = chosen();
    const stop = chosenStop();

    if (target?.depth === undefined || !stop) {
      return;
    }

    const isKnown = !isPending(stop) && knownEnd(stop) !== undefined;

    // Until it is drawn there, its place is a guess.
    if (isKnown && isDrawn()) {
      target.depth = depthOnScreen(stop);
    }
  };

  const isBelowScreen = (stop: Stop) => depthOnScreen(stop) >= viewHeight();

  const endOfStop = (stop: Stop) => {
    const end = endOf(stop) ?? stop;

    return end.block.top + bottomOf(end);
  };

  const isPartlyShown = (stop: Stop) => !isBelowScreen(stop) && endOfStop(stop) > scrollPosition();

  /** Whether half of a change is on screen, or as much of it as fills half of the screen. */
  const isMostlyShown = (stop: Stop) => {
    const start = topOf(stop) - scrollPosition();
    const end = endOfStop(stop) - scrollPosition();
    const shown = Math.min(end, viewHeight()) - Math.max(start, 0);

    return shown >= Math.min(end - start, viewHeight()) / 2;
  };

  const startsOnScreen = (stop: Stop) => topOf(stop) >= scrollPosition() - 1;

  /** Goes through all changes of the blocks on screen, because only blocks are sure to be in order. */
  const shownUnlevel = () => {
    const all = stops.all();
    const start = scrollPosition();
    const first = firstStop(all, ({ block }) => block.top + block.height <= start);
    const end = firstStop(all, ({ block }) => block.top < start + viewHeight());

    return all.slice(Math.max(0, first - 1), end).filter(isPartlyShown);
  };

  /** The changes of which some is on screen, from the top down. */
  const shownStops = () => {
    if (!isLevel()) {
      return shownUnlevel();
    }

    const all = stops.all();
    const first = firstStop(all, (stop) => topOf(stop) < scrollPosition() - 1);
    const end = firstStop(all, (stop) => !isBelowScreen(stop));

    // A long change can start above the screen.
    const above = all.slice(Math.max(0, first - 1), first).filter(isPartlyShown);

    return [...above, ...all.slice(first, end)];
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

  /** The change closest to the file at the top, when none is on screen. */
  const nearest = (index: number) => {
    const all = stops.all();
    const below = fromScreen(1);

    return [all[below - 1], all[below], all[stops.firstIn(index)]].find(
      (stop) => stop?.block.index === index,
    );
  };

  /** Whether a file has no changes to go to and nothing of it is above the screen. */
  const isWholeFile = (index: number) =>
    stopAt(index, 0) === undefined && startOf(index) >= scrollPosition() - 1;

  /** The change that was the current one last, as the review is laid out now. */
  const stopBefore = () => {
    if (!latest) {
      return undefined;
    }

    const { change, stop } = latest;
    const { index } = stop.block;
    const same = stopAt(index, change);

    return same?.line === stop.line
      ? same
      : stops.all().findLast(({ block, line }) => block.index === index && line <= stop.line);
  };

  /** The first change on screen that the reader still has to view, or else the first one. */
  const firstIn = (shown: readonly Stop[], isPlaceGiven: boolean) => {
    const isInView = isPlaceGiven ? startsOnScreen : isMostlyShown;
    // Otherwise Space would take back a mark that the reader did not point at.
    const left = shown.find((stop) => !isStopViewed(stop) && isInView(stop));

    return left ?? shown.find(isInView);
  };

  /** Whether the reader goes on from a change, wherever it is on screen. */
  const isLeaving = (before: Stop | undefined, inFile: readonly Stop[]) => {
    const picked = chosen();
    const index = active();

    if (picked) {
      return isLed(picked);
    }

    const isTurn = spot.isAtNewFile && before?.block.index !== index;

    const showsEnough = isWholeFile(index) || firstIn(inFile, false) !== undefined;

    return isTurn && showsEnough;
  };

  /** The current change after a scroll, or in a file that the reader went to. */
  const afterScroll = (before: Stop | undefined) => {
    const picked = chosen();
    const index = active();
    const onScreen = shownStops();
    const inFile = onScreen.filter(({ block }) => block.index === index);
    const isPlaceGiven = isLed(picked);
    const known = picked ? inFile : onScreen;
    const kept = isLeaving(before, inFile) ? undefined : known.find((stop) => stop === before);

    if (kept && isMostlyShown(kept)) {
      return kept;
    }

    // Space then marks the file.
    if (isWholeFile(index)) {
      return undefined;
    }

    const inTurn = spot.isInLastScreen ? firstIn(inFile, isPlaceGiven) : undefined;

    return inTurn ?? firstIn(known, isPlaceGiven) ?? kept ?? known[0] ?? nearest(index);
  };

  /** Whether the lines of a change are there, because until then nobody knows if it is viewed. */
  const isLoaded = (stop: Stop) => stop.block.rows === undefined || endOf(stop) !== undefined;

  const now = (): Stop | undefined => {
    const jumped = chosenStop() ?? matchStop();
    const before = jumped ? undefined : stopBefore();

    if (before && isDrawing()) {
      return before;
    }

    const stop = jumped ?? afterScroll(before);

    const isKept = stop === jumped || stop === before;
    const isKnown = isKept || !stop || isLoaded(stop);
    const isSettled = stop !== undefined && isKnown && !isPending(stop);

    latest = isSettled ? { change: stops.numberOf(stop), stop } : undefined;

    return stop;
  };

  const here = () => {
    const stop = now();

    return stop && isPartlyShown(stop) ? stop : undefined;
  };

  return {
    chosen: chosenStop,
    match: matchStop,
    now,
    forget(): void {
      latest = undefined;
    },
    here,
    fromScreen,
    isBelowScreen,
    isPartlyShown,
    matchPlace,
    depthOnScreen,
    keepDepth,
    isWhole,
    topFor,
  };
};
