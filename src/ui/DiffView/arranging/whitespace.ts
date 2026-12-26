import type { Gaps } from '../gaps/gaps.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import type { Layout } from '../layout/place.ts';
import { blockKey, isGap, locate } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import type { Stop } from '../layout/stops.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { Held, ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { HiddenCode } from './hiddenCode.ts';
import { blockWith, codeFrom, numberOf, stretchesIn } from './quietDiff.ts';
import type { QuietFiles, Whitespace } from './quietFiles.ts';
import type { ShownLines } from './shownLines.ts';

interface Context {
  readonly quiet: Omit<QuietFiles, 'stateOf'>;
  readonly laid: Pick<LaidOut, 'plan' | 'startOf'>;
  readonly mounted: MountedBlocks;
  readonly gaps: Gaps;
  readonly stops: StopList;
  /** The change last jumped to. */
  readonly chosenStop: () => Stop | undefined;
  readonly shown: Pick<ShownLines, 'note' | 'report'>;
  readonly hidden: Pick<HiddenCode, 'drawGaps' | 'stopFollowing'>;
  readonly spot: ReadingSpot;
  readonly scroller: Pick<Scroller, 'scrollPosition' | 'seek'>;
  readonly layout: () => Layout;
  /** Whether an action has to wait until the page at the top is drawn. */
  readonly waitForTop: (action: () => void) => boolean;
  readonly clearSelection: () => void;
  /** Lays the review out again. */
  readonly showFiles: () => void;
  readonly draw: () => void;
  readonly settleLine: () => void;
  readonly noteLine: () => void;
  readonly refreshHeader: (index: number) => void;
}

/** Turns files to their diff with or without whitespace changes. */
export interface WhitespaceTurning {
  /** Draws the files whose whitespace changes now hide or show, and keeps the line at the top. */
  readonly turn: (next: Whitespace) => void;
  /** Whether a file has to change to its other diff. */
  readonly isTurning: (index: number) => boolean;
}

export const whitespaceTurning = ({
  quiet: { files, entryOf, isHiding, choose },
  laid,
  mounted,
  gaps,
  stops,
  chosenStop,
  shown,
  hidden,
  spot,
  scroller: { scrollPosition, seek },
  layout,
  waitForTop,
  clearSelection,
  showFiles,
  draw,
  settleLine,
  noteLine,
  refreshHeader,
}: Context): WhitespaceTurning => {
  const stretchesOf = (index: number) => stretchesIn(laid.plan.blocks, index, layout(), gaps);
  const blockAtTop = () => laid.plan.blocks[locate(laid.plan.blocks, scrollPosition())];

  /** What to hold when hidden lines are at the top: the code below, or else those lines. */
  const holdBelow = (stretches: ReturnType<typeof stretchesOf>) => {
    const top = blockAtTop();

    if (!top || !isGap(top)) {
      return undefined;
    }

    const place = stretches.findIndex(({ block }) => block === top);
    const { block = top, right } = codeFrom(stretches, place) ?? stretches[place] ?? {};

    return { block, number: right, distance: block.top - scrollPosition() };
  };

  /** Remembers the line at the top of a file, to find it again in the other diff of the file. */
  const holdNumber = (index: number, atTop: Held | undefined) => {
    const stretches = stretchesOf(index);
    const below = holdBelow(stretches);
    const code = below?.block.rows === undefined ? undefined : below.block;
    const line = atTop ?? (code && spot.firstLineOf(code));
    const { side } = line?.place ?? { side: 'right' };
    const number = line ? numberOf(stretches, line.place) : below?.number;
    const distance = below?.distance ?? 0;
    const own = line ?? { offset: 0, top: distance, index, scroll: 0 };

    return () => {
      const found = blockWith(stretchesOf(index), side, number ?? 0);
      const target = found?.next ?? found?.block;

      if (!found || !target) {
        return false;
      }

      // Another line starts at its own first row.
      const offset = found.next ? 0 : own.offset;

      // Only the end of a file has no code after it.
      return isGap(target)
        ? below !== undefined && spot.pin(blockKey(target), distance)
        : spot.seekLine({ ...own, offset, place: { page: target.page, side, line: found.line } });
    };
  };

  /** Keeps the change jumped to only when the other diff starts one at the same line. */
  const followChange = (stop: Stop) => {
    const { index } = stop.block;

    const place = stops
      .all()
      .findIndex(
        ({ block, line, removed }) =>
          block.index === index && line === stop.line && removed === stop.removed,
      );

    delete spot.chosen?.line;
    spot.leaveMarked();

    if (place === -1) {
      spot.stopSettling();
      spot.forgetChange(index);
    } else if (spot.chosen) {
      spot.chosen.change = place - stops.firstIn(index);
    }
  };

  const isTurning = (index: number) => {
    const file = files[index];

    return file?.quiet !== undefined && isHiding(index) !== (file.isQuiet === true);
  };

  const turnFiles = (indices: ReadonlySet<number>) => {
    for (const index of indices) {
      const file = entryOf(index);

      if (file) {
        // Until the diff says something, the page takes it to show what it did at first.
        shown.note(index);
        files[index] = file;
        gaps.turn(index);
      }
    }
  };

  const refreshHeaders = () => {
    for (const { block } of Array.from(mounted.values())) {
      const { quiet: own, inWhole } = block.file;
      const comparesQuiet = typeof inWhole === 'object' && inWhole.quiet !== undefined;
      const saysCounts = own !== undefined || comparesQuiet;

      if (block.page < 0 && saysCounts) {
        refreshHeader(block.index);
      }
    }
  };

  /** Remembers the place of the reader. Says how to go back once some files are drawn anew. */
  const holdReader = (turned: ReadonlySet<number>) => {
    const line = spot.checkHeld() ?? spot.lineAtTop();
    const anchor = spot.anchorAtTop();
    const delta = scrollPosition() - (anchor?.top ?? 0);
    const index = line?.index ?? anchor?.index ?? -1;
    const hold = holdNumber(index, line);
    const isHeader = anchor === undefined || anchor.page < 0;
    const isMoved = turned.has(index) && !isHeader;

    return () => {
      if (spot.chosen?.settling === true || !isMoved) {
        spot.returnTo(anchor, delta);
        spot.holdLine(line);
      } else if (!hold()) {
        seek(laid.startOf(index));
      }
    };
  };

  const arrange = () => {
    const indices = Array.from(files.keys()).filter(isTurning);
    const turned = new Set(indices);

    if (turned.size === 0) {
      refreshHeaders();

      return;
    }

    const top = blockAtTop()?.index ?? -1;

    // Only the pages of the files that change are drawn anew.
    if (turned.has(top) && !spot.checkHeld() && waitForTop(arrange)) {
      return;
    }

    spot.checkChosen();

    // A match chosen while the top page loaded needs to be found again in the new diff.
    if (spot.chosen?.match && turned.has(spot.chosen.index)) {
      spot.chosen.match = 'found';
      spot.chosen.settling = true;
    }

    const goBack = holdReader(turned);
    const stop = chosenStop();

    clearSelection();
    turnFiles(turned);
    hidden.stopFollowing();
    spot.held = undefined;
    showFiles();

    if (stop && turned.has(stop.block.index)) {
      followChange(stop);
    }

    goBack();
    draw();
    refreshHeaders();

    shown.report(turned);
    turned.forEach(hidden.drawGaps);

    settleLine();
    noteLine();
  };

  return {
    turn(next): void {
      const index = spot.chosen?.index ?? -1;
      const wasHiding = isHiding(index);

      if (!choose(next)) {
        return;
      }

      // The place of an earlier match is in the diff that goes away.
      if (spot.chosen?.match && files[index]?.quiet && isHiding(index) !== wasHiding) {
        spot.stopSettling();
        delete spot.chosen.match;
      }

      arrange();
    },
    isTurning,
  };
};
