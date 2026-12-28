import { countLines } from '../../../core/lineRanges.ts';
import type { Spot } from '../layout/place.ts';
import type { Block } from '../layout/reviewLayout.ts';
import { rowFrom } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { drawnIn, lacksChanges } from '../mounted.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { Hunk } from '../selection/picks.ts';
import type { Selected } from '../selection/selection.ts';
import type { Chosen, Marked } from './currentStop.ts';
import { finishPause } from './finishPause.ts';
import { pickIn } from './partMarks.ts';
import type { PartMarks, Picked, PickedLines } from './partMarks.ts';

/** Tells whether the reader is still where they were. */
type IsHere = () => boolean;

interface Context {
  readonly marks: Pick<
    PartMarks,
    'hunkOf' | 'isStopViewed' | 'isViewed' | 'left' | 'linesOf' | 'nextFrom'
  >;
  readonly mounted: MountedBlocks;
  readonly blocks: () => readonly Block[];
  readonly report: {
    /** Lines were marked, or their marks were taken away. */
    readonly lines: (picked: readonly Picked[], viewed: boolean, go: boolean) => void;
    readonly turned: (index: number) => void;
    /** The review goes on from a viewed file, which only V takes back. */
    readonly skipped: (index: number) => void;
    /** There is no change to mark at the place that a list led to. */
    readonly unchanged: () => void;
  };
  readonly selection: {
    readonly now: () => readonly Selected[];
    readonly select: (hunk: Hunk) => void;
    readonly clear: () => void;
    readonly read: () => Promise<{
      readonly found: PickedLines | undefined;
      readonly isLatest: boolean;
    }>;
  };
  readonly stops: {
    /** The change last jumped to. */
    readonly chosen: () => Stop | undefined;
    readonly match: () => Stop | undefined;
    /** Where the match or the place in a document is, whether it changed or not. */
    readonly matchPlace: () => Pick<Stop, 'block' | 'row'> | undefined;
    /** The change that Space marks. */
    readonly current: () => Stop | undefined;
    readonly after: (stop: Stop) => Stop | undefined;
    readonly at: (place: PickedLines['first']) => Stop | undefined;
    readonly firstIn: (index: number) => Stop | undefined;
    /** The number that the change at a row has now. */
    readonly numberAt: (place: PickedLines['first']) => number;
    /** Its place among the changes of its file. */
    readonly numberOf: (stop: Stop) => number;
    /** The change that a line is in, or nothing when the line did not change. */
    readonly around: (index: number, line: Spot) => Promise<Stop | undefined>;
  };
  /** Goes to a change of a file, or only makes it the current one. */
  readonly moveTo: (index: number, change: number, go: boolean) => void;
  /** Goes on from what was marked to another change of its file. */
  readonly pastMarked: (index: number, marked: Marked, change: number) => void;
  readonly picked: () =>
    | Readonly<Pick<Chosen, 'index' | 'change' | 'match' | 'goal' | 'aim'>>
    | undefined;
  readonly currentFile: () => number;
  /** Remembers where the reader is. */
  readonly holdPlace: () => IsHere;
  /** Takes in a scroll that was not handled yet. */
  readonly catchUp: () => void;
  readonly isViewed: (index: number) => boolean;
  readonly isClosed: (index: number) => boolean;
  /** Whether a file was just finished and is still open. */
  readonly isFinishing: (index: number) => boolean;
  /** Closes the files that were just finished. */
  readonly closeFinished: () => void;
  /** Whether this is beside the diff, where the review never goes on. */
  readonly aside: boolean;
  readonly signal: AbortSignal;
  /** Whether a file shows its other diff before long. */
  readonly isTurning: (index: number) => boolean;
  readonly isOnScreen: (element: Element) => boolean;
  /** Whether another version of the review is on screen. */
  readonly isHeldBack: () => boolean;
  /** Marks the current file as a whole. */
  readonly pressFile: () => void;
}

/** Marks what the reader presses Space at, and goes on to what is left. */
export interface Pressing {
  /** Does one thing at a time, because each press depends on the marks of the one before it. */
  readonly once: (action: (isHere: IsHere) => Promise<void>) => void;
  /** Marks the changed lines that are selected. */
  readonly pressSelected: () => void;
  /** Marks what is selected, or the current change. */
  readonly pressPart: () => void;
  /** Whether the next marks leave the reader at the place that a list led to. */
  readonly stay: (stays: boolean) => void;
  /** Which of these files Space just finished, and stay open for now. */
  readonly held: (files: readonly number[]) => readonly number[];
  /** Continues what waits for new marks. */
  readonly answer: () => void;
}

/** Where the lines to mark start in the file of a change: at the first selected one, or with it. */
const startOf = (stop: Stop, lines: PickedLines | undefined) =>
  lines?.first.block.index === stop.block.index ? lines.first : stop;

export const pressing = ({
  marks,
  mounted,
  blocks,
  report,
  selection,
  stops,
  moveTo,
  pastMarked,
  picked: pickedFile,
  currentFile,
  holdPlace,
  catchUp,
  isViewed,
  isClosed,
  isFinishing,
  closeFinished,
  aside,
  signal,
  isTurning,
  isOnScreen,
  isHeldBack,
  pressFile,
}: Context): Pressing => {
  const pause = finishPause(globalThis, signal);
  let isPressing = false;
  let staysHere = false;
  /** The file that stays open when the lines that are marked finish it. */
  let holding: number | undefined;
  let answer: (() => void) | undefined;
  /** What the reader was at when they finished a file. */
  let finishedAt: ReturnType<typeof pickedFile>;

  const isCurrentShown = () =>
    Array.from(mounted.values()).some(({ element, block }) => {
      const drawn = block.row ? undefined : drawnIn(mounted, block.page);
      const lines = drawn?.querySelectorAll('[data-current]') ?? [];

      return [...lines, element].some(
        (shown) => shown.hasAttribute('data-current') && isOnScreen(shown),
      );
    });

  const nextMarks = () =>
    new Promise<void>((resolve) => {
      answer = resolve;
    });

  /** Goes on from a file that is finished, and says whether that led to another one. */
  const leaveFile = async (index: number) => {
    holding = undefined;

    if (aside) {
      closeFinished();

      return false;
    }

    // Nothing answers a version that is about to go.
    if (isHeldBack()) {
      return false;
    }

    const answered = nextMarks();

    report.skipped(index);
    await answered;

    const now = pickedFile();

    return now !== undefined && now.index !== index;
  };

  /**
   * Marks lines, or takes their marks away. After marking, the next change of the file that is not
   * fully viewed becomes the current one. Says whether the review went on from the lines.
   */
  const markPicked = async (
    picked: readonly Picked[],
    adding: boolean,
    stop: Stop,
    isHere: IsHere,
    lines?: PickedLines,
  ): Promise<boolean> => {
    const { index } = stop.block;
    let isGoing = false;

    if (marks.isViewed(picked) !== adding) {
      const answered = nextMarks();

      isGoing = isHere();
      holding = isGoing ? index : undefined;
      report.lines(picked, adding, isGoing);
      await answered;
    }

    // The review goes on from a file that is finished, once the reader has seen that.
    if (isViewed(index)) {
      finishedAt = pickedFile();

      const goesOn = isGoing && (await pause.wait());

      return goesOn && isFinishing(index) && leaveFile(index);
    }

    holding = undefined;

    // The marks can have parted the change, or joined it with those beside it.
    const change = stops.numberAt(startOf(stop, lines));
    const next = adding ? await marks.nextFrom(index, change) : change;

    // The reader can have gone elsewhere by now.
    if (next === undefined || !isHere()) {
      return false;
    }

    if (next !== change) {
      pastMarked(index, { change, lines }, next);

      return adding;
    }

    moveTo(index, next, false);

    // The marked lines can be off screen, and the next press may not mark lines that nobody has seen.
    if (!isCurrentShown()) {
      moveTo(index, next, true);
    }

    return adding;
  };

  /** Selects the first change from the current one on that is not fully viewed. */
  const selectNext = async () => {
    const { index, change } = pickedFile() ?? {};

    if (index === undefined || isClosed(index)) {
      return;
    }

    if (typeof change !== 'number') {
      const isHere = holdPlace();
      const next = await marks.nextFrom(index, 0);

      if (next === undefined || !isHere()) {
        return;
      }

      moveTo(index, next, true);
    }

    const stop = stops.chosen();
    const isStill = holdPlace();
    const hunk = stop && (await marks.hunkOf(stop));

    if (hunk && isStill() && selection.now().length === 0) {
      selection.select(hunk);
    }
  };

  const once = (action: (isHere: IsHere) => Promise<void>) => {
    if (isPressing) {
      return;
    }

    isPressing = true;

    const done = () => {
      isPressing = false;
    };

    // A page that cannot load marks nothing.
    action(holdPlace()).then(done).catch(done);
  };

  const pressSelected = () => {
    const pages = selection.now().flatMap((part) => (part.kind === 'code' ? part.pages : []));

    if (pages.some((page) => lacksChanges(mounted.get(page)))) {
      return;
    }

    once(async (isHere) => {
      const { found, isLatest } = await selection.read();
      const last = found?.picked.at(-1);

      if (!isLatest || !found || !last) {
        return;
      }

      const top = blocks().find(({ index, page }) => index === last.index && page >= 0);
      const isFirst = last.index === found.first.block.index;
      const stop = isFirst ? stops.at(found.first) : top && stops.firstIn(top.index);

      const adding = !marks.isViewed(found.picked);

      // Lines that lose their mark stay selected, so another press marks them again.
      if (adding) {
        selection.clear();
      }

      const wentOn = stop && (await markPicked(found.picked, adding, stop, isHere, found));

      if (wentOn === true) {
        await selectNext();
      }
    });
  };

  /** Whether the reader sees an error or a page that still loads in the place of a change. */
  const isMissing = (stop: Stop) => {
    const next = stops.after(stop);

    return Array.from(mounted.values()).some(({ element, block, loading, failed: isBroken }) => {
      const isChange = block.page >= 0 && block.gap === undefined;
      const isInFile = isChange && block.index === stop.block.index;
      const isInside = rowFrom(stop, block) < rowFrom(next, block);
      const isAwaited = loading === true && isOnScreen(element);
      const isUnread = isBroken === true || isAwaited;

      return isInFile && isInside && isUnread;
    });
  };

  const markStop = (stop: Stop) => {
    // Reading the page again here would mark lines that nobody has seen.
    if (isMissing(stop)) {
      return;
    }

    once(async (isHere) => {
      const { index } = stop.block;
      // Read before the pages load, so a press does what the change on screen says.
      const adding = !marks.isStopViewed(stop);
      const lines = await marks.linesOf(stop);

      const isEmpty = countLines(lines) === 0;
      const isLeft = !adding && (marks.left(index) ?? 0) > 0;

      if (isEmpty || isLeft) {
        const next = await marks.nextFrom(index, stops.numberAt(stop));

        // A document does not show every line. Those that are left go with the whole file.
        if (next === undefined) {
          report.turned(index);

          return;
        }

        if (isEmpty) {
          if (isHere()) {
            moveTo(index, next, true);
          }

          return;
        }
      }

      await markPicked([pickIn(stop.block, lines)], adding, stop, isHere);
    });
  };

  /** The change that holds the place in a rendered document, if the place itself changed. */
  const findInDocument = async () => {
    const place = stops.matchPlace();
    const stop = place && stops.at(place);
    const hunk = stop && (await marks.hunkOf(stop));
    const row = place?.block.row;

    return row && hunk?.kind === 'blocks' && hunk.blocks.includes(row) ? stop : undefined;
  };

  /** The change at the place that a list led to, and nothing when that place did not change. */
  const findPlace = async () => {
    const { index, match, goal, aim } = pickedFile() ?? {};

    if (goal !== undefined) {
      return findInDocument();
    }

    if (match !== undefined) {
      return stops.match();
    }

    // A comment on a file has no line to look at.
    return index !== undefined && aim ? stops.around(index, aim) : stops.current();
  };

  /** Marks the place that a list led to, or takes its mark away, and stays there. */
  const pressPlace = () => {
    once(async (isHere) => {
      const stop = await findPlace();
      const lines = stop && (await marks.linesOf(stop));

      if (!isHere()) {
        return;
      }

      if (!stop || !lines || countLines(lines) === 0) {
        report.unchanged();

        return;
      }

      if (!isMissing(stop) && !isTurning(stop.block.index)) {
        const answered = nextMarks();

        // A file that is finished stays open until the reader goes on.
        report.lines([pickIn(stop.block, lines)], !marks.isStopViewed(stop), true);
        await answered;
      }
    });
  };

  /** Whether the reader went to the current change itself, not only to its file. */
  const isPointed = () => (stops.chosen() ?? stops.match()) !== undefined;

  const goToLeft = (stop: Stop) => {
    once(async (isHere) => {
      const { index } = stop.block;
      const next = await marks.nextFrom(index, stops.numberOf(stop));

      if (next !== undefined && isHere()) {
        moveTo(index, next, true);
      }
    });
  };

  const pressStop = (stop: Stop) => {
    if (!isPointed() && marks.isStopViewed(stop)) {
      goToLeft(stop);
    } else if (isCurrentShown()) {
      markStop(stop);
    } else {
      moveTo(stop.block.index, stops.numberOf(stop), true);
    }
  };

  /** Marks the current change. A file without changes is marked as a whole. */
  const pressCurrent = () => {
    catchUp();

    const stop = stops.current();
    const index = stop?.block.index ?? currentFile();

    // The reader did something else during the pause, but is still at the change they marked.
    if (isFinishing(index) && pickedFile() === finishedAt) {
      once(async () => {
        await leaveFile(index);
      });

      return;
    }

    if (isViewed(index) && !(stop && isPointed())) {
      report.skipped(index);

      return;
    }

    // What is left of the file is already counted for its other diff.
    if (stop && isTurning(index)) {
      return;
    }

    // Something besides lines can change after all of them were viewed, such as the file's mode.
    if (!stop || marks.left(index) === 0) {
      pressFile();
    } else {
      pressStop(stop);
    }
  };

  /** Whether the reader is still at the place that a list led to, and did not go on to a change. */
  const isAtPlace = () => {
    catchUp();

    const picked = pickedFile();

    if (!staysHere || !picked) {
      return false;
    }

    const { match, aim, change } = picked;

    return change === undefined || match !== undefined || aim !== undefined;
  };

  const pressPart = () => {
    if (isHeldBack()) {
      return;
    }

    // Nobody has seen the next change yet, so this press only goes there.
    if (pause.press() || isPressing) {
      return;
    }

    if (selection.now().length > 0) {
      pressSelected();
    } else if (isAtPlace()) {
      pressPlace();
    } else {
      pressCurrent();
    }
  };

  return {
    once,
    pressSelected,
    pressPart,
    stay(stays): void {
      staysHere = stays;
    },
    held(files): readonly number[] {
      const finished = files.filter((index) => index === holding && isViewed(index));

      // Another key can take the mark back, and later mark the file as a whole.
      holding = finished[0];

      return finished;
    },
    answer: () => {
      answer?.();
    },
  };
};
