import { countLines, noLines } from '../../../core/lineRanges.ts';
import type { Layout } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import { holdsChange, markLines, rowFrom, showViewedLines } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { drawnIn } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { Drawing } from '../pages/pageRenderer/pageRenderer.ts';
import { changeBands, hasBands } from './changeBands.ts';
import { changeFrame } from './changeFrame.ts';
import { moveBands } from './moveBands.ts';
import type { MoveContext } from './moveBands.ts';
import { markMoves } from './movedLines.ts';
import type { PartMarks } from './partMarks.ts';
import type { StopDepths } from './stopDepths.ts';

interface Context extends MoveContext {
  readonly signal: AbortSignal;
  readonly canvas: HTMLElement;
  readonly mounted: MountedBlocks;
  readonly marks: Pick<PartMarks, 'endOf' | 'isViewed' | 'viewed'>;
  readonly stops: Pick<StopList, 'after'>;
  readonly depths: Pick<StopDepths, 'bottomOf' | 'depthOf' | 'isUnwrapped'>;
  readonly layout: () => Layout;
  readonly drawing: () => Pick<Drawing, 'connected'>;
  readonly isFileViewed: (index: number) => boolean;
  /** Whether pages are being drawn, when each measurement would lay them out again. */
  readonly isDrawing: () => boolean;
}

/** Shows on the drawn pages which change is the current one, and what is viewed. */
export interface ChangeMarks {
  readonly show: (items: Iterable<Mounted>, current: Stop | undefined) => void;
  /** Puts the frame around the current change where its lines are, once they are drawn. */
  readonly placeFrame: (current: Stop | undefined) => void;
  /** Other lines are viewed, so every page shows its marks again. */
  readonly renew: () => void;
  /** The wrapped pages that are still there and whose changes are at a guess, once each. */
  readonly takeUnmeasured: () => readonly Mounted[];
}

export const changeMarks = ({
  signal,
  canvas,
  mounted,
  marks,
  stops,
  depths,
  layout,
  drawing,
  isFileViewed,
  isDrawing,
  ...review
}: Context): ChangeMarks => {
  const frame = changeFrame({ canvas, mounted, marks, stops, depths });

  const moves = moveBands({ ...review, canvas, mounted, drawing });

  const bands = changeBands(signal, (root) => {
    const page = root.host.closest<HTMLElement>('[data-page]')?.dataset.page;
    const item = mounted.get(Number(page));

    if (item) {
      item.stopDepths = undefined;
    }

    moves.place();
  });

  let viewedVersion = 1;
  const unmeasured = new Set<Mounted>();

  const isRowViewed = (block: Block) => {
    const { index, row } = block;

    if (!holdsChange(block)) {
      return false;
    }

    const lines = row?.lines ?? noLines;

    return countLines(lines) > 0 ? marks.isViewed([{ index, lines }]) : isFileViewed(index);
  };

  const markPage = (item: Mounted, drawn: ShadowRoot, from: number, to: number) => {
    const { commented = [], moves: moved } = item.block.file;
    const isMarked = item.markedFrom === from && item.markedTo === to;

    if (drawing().connected && !(isMarked && item.viewedMark === viewedVersion)) {
      bands.expect(drawn);
    }

    if (!isMarked) {
      markLines(drawn, layout(), { from, to, commented });

      if (drawing().connected) {
        markMoves(drawn, moved);
      }

      item.markedFrom = from;
      item.markedTo = to;
    }

    if (item.viewedMark !== viewedVersion) {
      showViewedLines(drawn, marks.viewed(item.block.index), commented);
      item.viewedMark = viewedVersion;
    }

    if (isDrawing() && item.stopDepths === undefined && !depths.isUnwrapped(item)) {
      unmeasured.add(item);
    }
  };

  const markItem = (item: Mounted, stop: Stop | undefined, next: Stop | undefined) => {
    const { block, element } = item;
    const inside = block.index === stop?.block.index;
    const from = inside ? rowFrom(stop, block) : Infinity;
    const to = rowFrom(next, block);
    const drawn = block.row ? undefined : drawnIn(mounted, block.page);
    const isWhole = !drawn && holdsChange(block);

    element.toggleAttribute('data-current', isWhole && from === 0 && to > 0);
    element.toggleAttribute('data-viewed', !drawn && isRowViewed(block));

    if (drawn) {
      markPage(item, drawn, from, to);
    }
  };

  /** Puts what shows the current change around it: the bands in two connected columns, or the frame. */
  const placeFrame = (current: Stop | undefined) => {
    bands.draw();
    moves.place();

    const pages = Array.from(mounted.values()).filter(
      ({ block }) => block.index === current?.block.index && block.rows !== undefined,
    );

    const isBanded =
      drawing().connected &&
      pages.some(({ block }) => {
        const drawn = drawnIn(mounted, block.page);

        return drawn !== undefined && hasBands(drawn);
      });

    const framed = isBanded ? undefined : current;

    frame.place(framed);
  };

  return {
    show(items, current): void {
      const next = current && stops.after(current);

      for (const item of items) {
        // Unchanged code that the reader opened is part of no change.
        if (item.block.page >= 0 && item.block.gap === undefined) {
          markItem(item, current, next);
        }
      }

      if (!isDrawing()) {
        placeFrame(current);
      }
    },
    placeFrame,
    renew(): void {
      viewedVersion++;

      // Changes can start at other rows now, which were not measured.
      for (const item of mounted.values()) {
        item.stopDepths = undefined;
      }
    },
    takeUnmeasured(): readonly Mounted[] {
      const items = Array.from(unmeasured).filter(
        (item) => mounted.get(blockKey(item.block)) === item,
      );

      unmeasured.clear();

      return items;
    },
  };
};
