import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { ReadingSpot, TopPlace } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { Folding } from './folding.ts';

interface Context {
  readonly root: HTMLElement;
  readonly node: HTMLElement;
  /** Whether the review has files, also when none of them is listed. */
  readonly hasFiles: boolean;
  /** The files in the diff, from the top down. */
  readonly order: { listed: readonly number[] };
  readonly laid: Pick<LaidOut, 'plan' | 'startOf'>;
  readonly spot: ReadingSpot;
  readonly scroller: Pick<Scroller, 'scrollPosition' | 'seek'>;
  /** Where to scroll for a file, or for what was chosen in it. */
  readonly topFor: (index: number) => number;
  readonly open: Folding['open'];
  readonly showFiles: () => void;
  readonly draw: () => void;
}

/** Shows other files, or the same ones in another order. */
export interface Listing {
  /** Shows the files that are listed when the diff starts. */
  readonly start: () => void;
  readonly arrange: (next: readonly number[]) => void;
  /** What is at the top of the screen, or was there before it was left out. */
  readonly placeAtTop: () => TopPlace;
  /** Remembers where the reader is. Tells later whether they are still there. */
  readonly holdPlace: () => () => boolean;
}

export const listing = ({
  root,
  node,
  hasFiles,
  order,
  laid,
  spot,
  scroller: { scrollPosition, seek },
  topFor,
  open,
  showFiles,
  draw,
}: Context): Listing => {
  /** How far the diff scrolled because other files came and went, and not the reader. */
  let rearranged = 0;

  const showListed = (wasListed: readonly number[]) => {
    const { listed } = order;
    const only = listed.length === 1 ? listed[0] : undefined;
    const wasAlone = wasListed.length === 1 && wasListed[0] === only;

    // The page would be empty below the header of a closed file.
    if (only !== undefined && !wasAlone) {
      open(only);
    }

    root.inert = hasFiles && listed.length === 0;
    showFiles();
  };

  const isStartSeen = (index: number) => {
    const depth = laid.startOf(index) - scrollPosition();

    return depth >= 0 && depth < node.clientHeight;
  };

  const pickedInView = () =>
    spot.chosen && isStartSeen(spot.chosen.index) ? spot.chosen.index : undefined;

  /** The files above a picked one can go elsewhere, and take what is on screen with them. */
  const keepSeen = (seen: number | undefined) => {
    if (seen !== undefined && spot.chosen?.index === seen && !isStartSeen(seen)) {
      seek(topFor(seen));
      spot.lost = undefined;
    }
  };

  const placeAtTop = (): TopPlace => {
    if (spot.lost?.scroll === node.scrollTop) {
      return spot.lost;
    }

    const anchor = spot.anchorAtTop();

    return { anchor, delta: scrollPosition() - (anchor?.top ?? 0), order: order.listed };
  };

  /** Whether too little is left below a place to show it at the top. */
  const isCutShort = ({ anchor, delta }: TopPlace) => {
    const atEnd = node.scrollTop >= node.scrollHeight - node.clientHeight - 1;
    const block = anchor && laid.plan.blocks.find((other) => blockKey(other) === blockKey(anchor));

    return atEnd && block !== undefined && block.top + delta - scrollPosition() >= 1;
  };

  /** The file to show in a place whose own file is left out: the next one, or else the last. */
  const nextListed = ({ anchor, order: earlier }: TopPlace) => {
    const { listed } = order;

    if (!anchor) {
      return listed[0] ?? -1;
    }

    const isListed = new Set(listed);

    return (
      earlier.slice(earlier.indexOf(anchor.index)).find((index) => isListed.has(index)) ??
      listed.at(-1) ??
      -1
    );
  };

  return {
    start(): void {
      showListed([]);
    },
    arrange(next): void {
      spot.checkChosen();

      const place = placeAtTop();
      const scroll = node.scrollTop;

      // A picked file that never reached the top must not pull the reader away from the one there.
      if (spot.chosen && Math.abs(scrollPosition() - topFor(spot.chosen.index)) >= 1) {
        spot.stopSettling();
      }

      const seen = pickedInView();
      const wasListed = order.listed;

      order.listed = next;
      showListed(wasListed);

      if (spot.chosen && !laid.plan.starts.has(spot.chosen.index)) {
        spot.chosen = undefined;
      }

      const picked = topFor(spot.chosen?.index ?? nextListed(place));

      spot.lost = undefined;

      const isHeld = spot.holdPosition(place.anchor, place.delta);

      if (!isHeld) {
        seek(picked);
      }

      if (!isHeld || isCutShort(place)) {
        spot.lost = place.anchor && { ...place, scroll: node.scrollTop };
      }

      keepSeen(seen);

      if (picked > scrollPosition() + node.clientHeight) {
        spot.chosen = undefined;
      }

      rearranged += node.scrollTop - scroll;
      draw();
    },
    placeAtTop,
    holdPlace(): () => boolean {
      spot.checkChosen();
      const from = spot.chosen;
      const scroll = node.scrollTop - rearranged;

      return () => {
        spot.checkChosen();

        return from ? spot.chosen === from : !spot.chosen && node.scrollTop - rearranged === scroll;
      };
    },
  };
};
