import type { FileHeaders } from '../fileHeader/headers.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import type { Documents } from '../layout/reviewLayout.ts';
import { isToView } from '../layout/rowLines.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { BlockDrawing } from '../pages/blockDrawing.ts';
import type { Row } from '../prose/markdown.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { Selection } from '../selection/selection.ts';

interface Context {
  readonly laid: LaidOut;
  readonly mounted: MountedBlocks;
  readonly documents: Pick<Documents, 'loaded'>;
  /** The row that each drawn row of a document shows. */
  readonly rowNodes: WeakMap<Element, Row>;
  readonly isClosed: (index: number) => boolean;
  readonly spot: ReadingSpot;
  readonly scroller: Pick<Scroller, 'resize' | 'scrollPosition' | 'seek'>;
  readonly selection: Pick<Selection, 'forget' | 'retain'>;
  readonly headers: Pick<FileHeaders, 'focusedIn' | 'restoreFocus'>;
  readonly prune: BlockDrawing['prune'];
  readonly draw: () => void;
  /** Tells how much of these files shows. */
  readonly reportShown: (indices: readonly number[]) => void;
}

/** Lays the review out again after its files changed. */
export interface Renewing {
  /** Keeps the selection unless the pages now shown no longer hold all of it. */
  readonly showFiles: () => void;
  /**
   * Draws a file again. It then goes to the page given, if the file still has it, unless something
   * else can be held in place.
   */
  readonly refresh: (index: number, page?: number, hold?: () => boolean) => void;
}

export const renewing = ({
  laid,
  mounted,
  documents,
  rowNodes,
  isClosed,
  spot,
  scroller: { scrollPosition, seek, resize },
  selection,
  headers,
  prune,
  draw,
  reportShown,
}: Context): Renewing => {
  const forgetHidden = () => {
    for (const [index, document] of documents.loaded) {
      if (!laid.plan.starts.has(index) || isClosed(index)) {
        selection.forget(document);
      }
    }
  };

  const showFiles = () => {
    const { pages: earlier } = laid.plan;

    laid.renew();
    selection.retain(earlier, laid.plan.pages);

    if (spot.held && !laid.plan.pages.includes(spot.held.place.page)) {
      spot.held = undefined;
    }

    forgetHidden();
    resize(true);
  };

  const invalidate = (index: number) => {
    const keep = new Set(mounted.keys());

    for (const [id, item] of mounted) {
      const row = rowNodes.get(item.element);

      if (row && documents.loaded.get(index)?.passages.has(row) === true) {
        keep.delete(id);
      }
    }

    keep.delete(-1 - index);
    prune(keep);
  };

  return {
    showFiles,
    refresh(index, page, hold = () => false): void {
      spot.checkChosen();

      const anchor = spot.anchorAtTop();
      const focused = headers.focusedIn(index);
      const delta = scrollPosition() - (anchor?.top ?? 0);

      invalidate(index);
      showFiles();
      reportShown([index]);

      const target = laid.plan.blocks.find((block) => {
        const changed = block.row ? isToView(block.row) : block.gap === undefined;

        if (!changed || block.index !== index || page === undefined) {
          return false;
        }

        return (
          block.page === page || block.row?.editPages.includes(page - block.file.first) === true
        );
      });

      if (hold()) {
        // Holding already moved there.
      } else if (target) {
        seek(target.top);
      } else if (!spot.holdPosition(anchor, delta) && spot.current === index) {
        seek(laid.startOf(index));
      }

      draw();

      headers.restoreFocus(index, focused);
    },
  };
};
