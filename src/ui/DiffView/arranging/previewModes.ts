import type { LaidOut } from '../layout/laidOut.ts';
import { pagesIn, placeIn } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import { locate } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Selection } from '../selection/selection.ts';
import type { Renewing } from './renewing.ts';

interface Context {
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly documents: Pick<Documents, 'estimates' | 'loaded' | 'rendered'>;
  /** The files whose preview cannot be drawn. */
  readonly failed: Set<number>;
  readonly spot: Pick<
    ReadingSpot,
    'chosen' | 'current' | 'forgetChange' | 'keepCurrent' | 'lineAtTop' | 'reached' | 'stopSettling'
  >;
  readonly layout: () => Layout;
  readonly scrollPosition: () => number;
  readonly forgetSelection: Selection['forget'];
  /** Whether an action has to wait until the page at the top is drawn. */
  readonly waitForTop: (action: () => void, file?: number) => boolean;
  readonly refresh: Renewing['refresh'];
  readonly openFile: (index: number) => void;
  /** Puts the first row back that the document had in the older version of the review. */
  readonly holdRow: (index: number) => boolean;
}

/** Turns documents to their preview or their source, and keeps the reader at the same page. */
export interface PreviewModes {
  readonly turn: (index: number, rich: boolean) => void;
  /** Turns a file to the other of the two, and opens it to show that. */
  readonly turnOver: (index: number) => void;
  /** The preview of a file is there. */
  readonly loaded: (index: number) => void;
  /** A preview that cannot be drawn gives way to the source by itself. */
  readonly giveUp: (index: number) => void;
}

export const previewModes = ({
  laid,
  documents,
  failed,
  spot,
  layout,
  scrollPosition,
  forgetSelection,
  waitForTop,
  refresh,
  openFile,
  holdRow,
}: Context): PreviewModes => {
  /** The page to go to in a preview once it is there. */
  const targets = new Map<number, number>();

  /** The page that a block shows. A preview that is not there yet stands for the page to go to. */
  const pageOf = ({ index, page, loading }: Block) =>
    loading === true ? (targets.get(index) ?? page) : page;

  /** The page of a file that shows at the top, as another layout numbers it. */
  const pageAtTop = (index: number, target: Layout): number | undefined => {
    const top = locate(laid.plan.blocks, scrollPosition());
    const first = laid.plan.blocks[top];

    if (first?.index !== index || first.page < 0) {
      return undefined;
    }

    // A document has no pages for the lines that the reader opened, so take what comes after them.
    const block = laid.plan.blocks
      .slice(top)
      .find((other) => other.gap === undefined || other.index !== index);

    if (block?.index !== index) {
      const { first: start, pages } = pagesIn(first.file, target);

      return start + pages.length - 1;
    }

    if (block !== first) {
      return placeIn(block.file, { page: block.page, side: 'right', line: 0 }, target).page;
    }

    const side = !block.row || block.row.block === 'del' ? 'left' : 'right';
    const place = spot.lineAtTop()?.place ?? { page: pageOf(block), side, line: 0 };

    return placeIn(block.file, place, target).page;
  };

  /** Lays a preview out as high as its source until it is there, so that the review ends no higher. */
  const reserveHeight = (index: number) => {
    const height = laid.plan.blocks
      .filter((block) => block.index === index && block.page >= 0)
      .reduce((sum, block) => sum + block.height, 0);

    if (height > 0) {
      documents.estimates.set(index, height);
    }
  };

  const turn = (index: number, rich: boolean) => {
    if (rich === documents.rendered.has(index)) {
      return;
    }

    const again = () => {
      turn(index, rich);
    };

    if (waitForTop(again, index)) {
      return;
    }

    const target = rich ? 'split' : layout();
    const destination = pageAtTop(index, target);

    if (spot.reached === index) {
      spot.keepCurrent();
    }

    if (rich) {
      failed.delete(index);
      documents.rendered.add(index);

      if (!documents.loaded.has(index)) {
        reserveHeight(index);

        if (destination !== undefined) {
          targets.set(index, destination);
        }
      }
    } else {
      const view = documents.loaded.get(index);

      if (view) {
        forgetSelection(view);
      }

      documents.rendered.delete(index);
      targets.delete(index);
    }

    if (!failed.has(index)) {
      spot.stopSettling();
      spot.forgetChange(index);
    } else if (typeof spot.chosen?.change === 'number') {
      // A load can keep the number of a change in the preview, and the source can count differently.
      spot.forgetChange(index);
    }

    refresh(index, destination);
  };

  return {
    turn,
    turnOver(index): void {
      openFile(index);
      turn(index, !documents.rendered.has(index));
    },
    loaded(index): void {
      const destination = spot.current === index ? targets.get(index) : undefined;

      targets.delete(index);
      refresh(index, destination, () => holdRow(index));
    },
    giveUp(index): void {
      failed.add(index);
      turn(index, false);
    },
  };
};
