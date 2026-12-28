import { isSameStyle, lineHeight } from '../../../kit/style/codeStyle.ts';
import type { CodeLook } from '../layout/codeLook.ts';
import { dress } from '../layout/columnRuler.ts';
import type { ColumnRuler } from '../layout/columnRuler.ts';
import { placeIn } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import type { FileEntry } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import type { Stop } from '../layout/stops.ts';
import type { TextWidth } from '../layout/textWidth.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { BlockDrawing } from '../pages/blockDrawing.ts';
import type { BlockHeights } from '../pages/blockHeights.ts';
import type { PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import { afterResize } from '../scroll/settle.ts';
import type { Settling } from '../scroll/settling.ts';

interface Context {
  readonly node: HTMLElement;
  readonly signal: AbortSignal;
  readonly ruler: Pick<ColumnRuler, 'card' | 'columns'>;
  readonly files: readonly FileEntry[];
  readonly look: CodeLook;
  readonly mounted: MountedBlocks;
  readonly spot: ReadingSpot;
  readonly stops: Pick<StopList, 'numberAt' | 'numberWith' | 'renew'>;
  /** Reads which lines are beside each other as they are drawn now. */
  readonly marks: { readonly pairAll: () => void };
  readonly scroller: Pick<Scroller, 'scrollPosition'>;
  readonly settling: Pick<Settling, 'settle' | 'waitForTop'>;
  /** The change last jumped to. */
  readonly chosenStop: () => Stop | undefined;
  readonly renderer: Pick<PageRenderer, 'arrange'>;
  readonly prune: BlockDrawing['prune'];
  /** The height of each page that was drawn. */
  readonly pageHeights: Map<number, number>;
  readonly width: Pick<TextWidth, 'renew'>;
  readonly heights: Pick<BlockHeights, 'forget'>;
  readonly showFiles: () => void;
  readonly draw: () => void;
  /** Runs an action, and gives the focus back to the comment that had it. */
  readonly keepFocus: (action: () => void) => void;
  readonly report: (drawn: Layout) => void;
}

/** Draws the code in another layout or style, and keeps the line at the top. */
export interface CodeArranging {
  readonly arrange: () => void;
  readonly close: () => void;
}

export const codeArranging = ({
  node,
  signal,
  ruler,
  files,
  look,
  mounted,
  spot,
  scroller: { scrollPosition },
  settling,
  chosenStop,
  renderer,
  prune,
  stops,
  marks,
  pageHeights,
  width,
  heights,
  showFiles,
  draw,
  keepFocus,
  report,
}: Context): CodeArranging => {
  const seekDrawn = (line: NonNullable<ReadingSpot['held']>) => {
    const file = files[line.index];

    return file !== undefined && spot.seekLine(line, placeIn(file, line.place, look.layout()));
  };

  /** Finds the change jumped to among the stops of the layout now drawn. */
  const keepChange = (stop: Stop | undefined, before: Layout) => {
    spot.leaveMarked();

    // The lines are drawn anew, so a long one has to be panned again.
    if (spot.chosen?.match) {
      spot.chosen.match = 'found';
    }

    marks.pairAll();
    stops.renew();

    if (!spot.chosen || stop?.block.rows === undefined) {
      return;
    }

    if (before === look.layout()) {
      spot.chosen.change = stops.numberAt(stop);
    } else if (stop.block.file.unified) {
      spot.chosen.line ??= stop;
      spot.chosen.change = stops.numberWith(stop.block, spot.chosen.line);
    }
  };

  const lineToKeep = (textSize: number) => {
    const line = spot.checkHeld() ?? spot.lineAtTop();
    // As much of the row stays hidden, so that a smaller one does not go out of sight.
    const grown = lineHeight(textSize) / look.rowHeight();

    return line && { ...line, top: line.top * grown };
  };

  const changedWidth = afterResize(globalThis.window, signal, () => {
    arranging.arrange();
  });

  const arrangeLater = () => {
    // The window or sidebar can be changing size again by the time the page is drawn.
    if (look.isAutomatic()) {
      changedWidth();
    } else {
      arranging.arrange();
    }
  };

  const redrawCode = () => {
    const next = look.next();

    if (!next) {
      return;
    }

    if (!spot.checkHeld() && settling.waitForTop(arrangeLater)) {
      return;
    }

    spot.checkChosen();

    const line = lineToKeep(next.textSize);
    const anchor = spot.anchorAtTop();
    const delta = scrollPosition() - (anchor?.top ?? 0);
    const kept = Array.from(mounted).filter(([, { block }]) => block.rows === undefined);

    const stop = chosenStop();

    prune(new Set(kept.map(([id]) => id)));
    const isRestyled = !isSameStyle(next, look.drawing);

    const drawn = look.layout();

    look.use(next);
    renderer.arrange(next);
    keepChange(stop, drawn);
    pageHeights.clear();

    if (isRestyled) {
      dress(node, next);
      width.renew();
      heights.forget();
    }

    spot.held = undefined;
    showFiles();

    if (spot.chosen?.settling === true || !line || !seekDrawn(line)) {
      spot.returnTo(anchor, delta);
    }

    draw();
    settling.settle();
    report(look.layout());
  };

  const arranging: CodeArranging = {
    arrange(): void {
      keepFocus(redrawCode);
    },
    close(): void {
      observer.disconnect();
    },
  };

  const observer = new ResizeObserver(changedWidth);

  observer.observe(ruler.card);
  observer.observe(ruler.columns);

  return arranging;
};
