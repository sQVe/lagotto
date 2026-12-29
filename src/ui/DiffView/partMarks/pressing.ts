import { countLines } from '../../../core/lineRanges.ts';
import type { Layout, Spot } from '../layout/place.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import { rowFrom } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { drawnIn, lacksChanges } from '../mounted.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { LineOf } from '../selection/rowRanges.ts';
import type { Selected, Selection } from '../selection/selection.ts';
import type { Chosen, Marked } from './currentStop.ts';
import { finishPause } from './finishPause.ts';
import { nextLeft } from './leftLines.ts';
import type { ChangedLine } from './leftLines.ts';
import { pickIn } from './partMarks.ts';
import type { PartMarks, Picked, PickedLines } from './partMarks.ts';
import type { SelectedButtons } from './selectedButtons.ts';

/** Tells whether the reader is still where they were. */
type IsHere = () => boolean;

interface Context {
  readonly marks: Pick<
    PartMarks,
    | 'changeAt'
    | 'changedBetween'
    | 'hunkOf'
    | 'isStopViewed'
    | 'isViewed'
    | 'left'
    | 'linesOf'
    | 'nextFrom'
  >;
  readonly mounted: MountedBlocks;
  readonly blocks: () => readonly Block[];
  readonly layout: () => Layout;
  readonly report: {
    /** Lines were marked, or their marks were taken away. */
    readonly lines: (picked: readonly Picked[], viewed: boolean, go: boolean) => void;
    readonly turned: (index: number) => void;
    /** The review goes on from a viewed file, which only M takes back. */
    readonly skipped: (index: number) => void;
    /** There is no change to mark at the place that a list led to. */
    readonly unchanged: () => void;
  };
  readonly selection: Pick<Selection, 'clear' | 'hold' | 'isPicking' | 'selected'> & {
    /** Whether the first line is still being read. */
    readonly isStarting: () => boolean;
    /** Goes on to a line, which is then the only selected one. */
    readonly goOn: (line: LineOf) => void;
  };
  readonly buttons: Pick<SelectedButtons, 'leave' | 'read'>;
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
    readonly wholeAt: StopList['wholeAt'];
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
  /** Marks the change that the buttons are for, or without one the changed lines that are selected. */
  readonly pressButton: (stop: Stop | undefined) => void;
  /** Marks what is selected, or the current change. */
  readonly pressPart: () => void;
  /** Whether the next marks leave the reader at the place that a list led to. */
  readonly stay: (stays: boolean) => void;
  /** Which of these files Space just finished, and stay open for now. */
  readonly held: (files: readonly number[]) => readonly number[];
  /** Continues what waits for new marks. */
  readonly answer: () => void;
}

const holds = (part: Selected, { side, page, line }: ChangedLine) => {
  if (part.kind !== 'code' || part.side !== side || !part.pages.includes(page)) {
    return false;
  }

  const isAfterFirst = page !== part.first.page || line >= part.first.line;
  const isBeforeLast = page !== part.last.page || line <= part.last.line;

  return isAfterFirst && isBeforeLast;
};

export const pressing = ({
  marks,
  mounted,
  blocks,
  layout,
  report,
  selection,
  buttons,
  stops,
  moveTo,
  pastMarked,
  picked: pickedFile,
  currentFile,
  holdPlace,
  catchUp,
  isViewed,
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

  /** Goes on from a file that is finished. */
  const leaveFile = async (index: number) => {
    holding = undefined;

    if (aside) {
      closeFinished();

      return;
    }

    // Nothing answers a version that is about to go.
    if (isHeldBack()) {
      return;
    }

    const answered = nextMarks();

    report.skipped(index);
    await answered;
  };

  /** Marks lines of a file, or takes their marks away, and says whether the file has more to view. */
  const turnLines = async (
    index: number,
    picked: readonly Picked[],
    adding: boolean,
    isHere: IsHere,
    finished?: () => void,
  ): Promise<boolean> => {
    let isGoing = false;

    if (marks.isViewed(picked) !== adding) {
      const answered = nextMarks();

      isGoing = isHere();
      holding = isGoing ? index : undefined;
      report.lines(picked, adding, isGoing);
      await answered;
    }

    if (!isViewed(index)) {
      holding = undefined;

      return true;
    }

    finishedAt = pickedFile();
    finished?.();

    // The review goes on from a file that is finished, once the reader has seen that.
    const goesOn = isGoing && (await pause.wait());

    if (goesOn && isFinishing(index)) {
      await leaveFile(index);
    }

    return false;
  };

  /** Makes a change the current one, and goes there when nobody can see it. */
  const stayAt = (index: number, change: number) => {
    moveTo(index, change, false);

    // The marked lines can be off screen, and the next press may not mark lines that nobody has seen.
    if (!isCurrentShown()) {
      moveTo(index, change, true);
    }
  };

  /**
   * Marks a change, or takes its mark away. After marking, the next change of the file that is not
   * fully viewed becomes the current one.
   */
  const markPicked = async (
    picked: readonly Picked[],
    adding: boolean,
    place: PickedLines['first'],
    isHere: IsHere,
  ) => {
    const { index } = place.block;

    if (!(await turnLines(index, picked, adding, isHere))) {
      return;
    }

    // The marks can have parted the change, or joined it with those beside it.
    const change = stops.numberAt(place);
    const next = adding ? await marks.nextFrom(index, change) : change;

    // The reader can have gone elsewhere by now.
    if (next === undefined || !isHere()) {
      return;
    }

    if (next === change) {
      stayAt(index, next);
    } else {
      buttons.leave();
      pastMarked(index, { change }, next);
    }
  };

  /** Goes on from marked lines when their change has none to select next. */
  const goPast = async (found: PickedLines, isSkipping: boolean, isHere: IsHere) => {
    const { index } = found.last.block;
    const from = isSkipping ? stops.wholeAt(found.last)?.after : undefined;
    const next = await marks.nextFrom(index, from ?? stops.numberAt(found.last));

    if (next === undefined || !isHere()) {
      return;
    }

    // Reading the changes can have parted them in another way.
    const change = stops.numberAt(found.last);
    const whole = stops.wholeAt(found.last);
    const isBack = isSkipping && whole?.parts.includes(next) === true;

    if (isBack && !aside) {
      report.skipped(index);
    } else if (next === change) {
      stayAt(index, next);
    } else {
      pastMarked(index, { change, lines: found }, next);
    }
  };

  /**
   * Marks the selected lines and selects the next one of their change. Lines that the reader skipped
   * stay as they are, and the review goes on to another change.
   */
  const markSelected = async (
    found: PickedLines,
    selected: readonly Selected[],
    isHere: IsHere,
  ) => {
    const { block, row } = found.last;
    const { index } = block;
    const isSame = selection.hold();

    const dropLines = () => {
      if (isSame()) {
        selection.clear();
      }
    };

    // The lines stay selected until the next one is, so that a quick key still goes on from them.
    if (!(await turnLines(index, found.picked, true, isHere, dropLines))) {
      return;
    }

    // The marks can have parted the change, but the reader goes on to all that is left of it.
    const whole = stops.wholeAt(found.last);
    const lines = whole ? await marks.changedBetween(whole.start, whole.end) : [];

    const last = lines.findLast((line) => {
      const isLevel = line.page === block.page && line.row === row;

      return isLevel && selected.some((part) => holds(part, line));
    });

    const line = last && nextLeft(lines, last, layout());

    if (line && isSame() && isHere()) {
      const place = marks.changeAt(line);

      if (place) {
        moveTo(index, stops.numberAt(place), false);
      }

      selection.goOn(line);
    } else if (isSame()) {
      const isSkipping = lines.some(({ isViewed: isDone }) => !isDone);

      selection.clear();
      await goPast(found, isSkipping, isHere);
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
    const pages = selection.selected().flatMap((part) => (part.kind === 'code' ? part.pages : []));

    if (pages.some((page) => lacksChanges(mounted.get(page)))) {
      return;
    }

    once(async (isHere) => {
      const { found, isLatest } = await buttons.read();
      const last = found?.picked.at(-1);

      if (!isLatest || !found || !last) {
        return;
      }

      if (!marks.isViewed(found.picked)) {
        await markSelected(found, selection.selected(), isHere);

        return;
      }

      const top = blocks().find(({ index, page }) => index === last.index && page >= 0);
      const isFirst = last.index === found.first.block.index;
      const stop = isFirst ? stops.at(found.first) : top && stops.firstIn(top.index);

      // Lines that lose their mark stay selected, so another press marks them again.
      if (stop) {
        await markPicked(found.picked, false, stop, isHere);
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
    // A press right after a click or V would mark something else than what is about to be selected.
    if (isHeldBack() || selection.isPicking() || selection.isStarting()) {
      return;
    }

    // Nobody has seen the next change yet, so this press only goes there.
    if (pause.press() || isPressing) {
      return;
    }

    if (selection.selected().length > 0) {
      pressSelected();
    } else if (isAtPlace()) {
      pressPlace();
    } else {
      pressCurrent();
    }
  };

  return {
    once,
    pressButton(stop): void {
      if (stop) {
        markStop(stop);
      } else {
        pressSelected();
      }
    },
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
