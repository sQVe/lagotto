import type { KeptPlace, KeptReview } from '../kept/kept.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { LostPlace, ReadingSpot, TopPlace } from '../scroll/readingSpot.ts';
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
  /** Takes in the files that are listed now, given which were before. */
  readonly start: (wasListed: readonly number[]) => void;
  /**
   * Shows these files, and goes back to what is listed again. Only its text finds a place whose
   * pages have other numbers by now, so that one is left to the caller.
   */
  readonly arrange: (
    next: readonly number[],
    placeNow: () => KeptPlace | undefined,
  ) => KeptPlace | undefined;
  /** What to go back to, for a newer version of the review. */
  readonly leftOut: () => KeptReview['lost'];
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

  const start = (wasListed: readonly number[]) => {
    const { listed } = order;
    const only = listed.length === 1 ? listed[0] : undefined;
    const wasAlone = wasListed.length === 1 && wasListed[0] === only;

    // The page would be empty below the header of a closed file.
    if (only !== undefined && !wasAlone) {
      open(only);
    }

    root.inert = hasFiles && listed.length === 0;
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

  const stillLost = () => (spot.lost?.scroll === node.scrollTop ? spot.lost : undefined);

  const placeAtTop = (): TopPlace => {
    const place = stillLost()?.place;

    if (place?.anchor) {
      return place;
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
  const nextListed = ({ anchor, kept, order: earlier }: LostPlace) => {
    const { listed } = order;
    const own = anchor?.index ?? kept?.index;

    if (own === undefined) {
      return listed[0] ?? -1;
    }

    const isListed = new Set(listed);

    return (
      earlier.slice(earlier.indexOf(own)).find((index) => isListed.has(index)) ??
      listed.at(-1) ??
      -1
    );
  };

  const isListed = (index: number | undefined): index is number =>
    index !== undefined && laid.plan.starts.has(index);

  /** Shows these files, and lets go of a picked one that is not among them. */
  const list = (next: readonly number[]) => {
    const wasListed = order.listed;

    order.listed = next;
    start(wasListed);

    showFiles();

    if (!isListed(spot.chosen?.index)) {
      spot.chosen = undefined;
    }
  };

  /** Whether the reader picked another file than the one they had picked before a filter. */
  const hasPickedOther = (before: number | undefined) =>
    spot.chosen !== undefined && spot.chosen.index !== before;

  /**
   * Goes back to a place, or else to a file near it, and remembers what is still left out. Returns
   * the place when only its text can find it.
   */
  const goBackTo = (place: LostPlace, picked: number | undefined, otherwise: number) => {
    spot.lost = undefined;

    const isHeld = spot.holdPosition(place.anchor, place.delta);

    if (!isHeld) {
      seek(otherwise);
    }

    const again = !isHeld && isListed(place.kept?.index) ? place.kept : undefined;

    if (again && hasPickedOther(picked)) {
      return undefined;
    }

    const isAway = !isHeld || isCutShort(place);
    const isPickAway = picked !== undefined && !isListed(picked);

    if (isAway || isPickAway) {
      spot.lost = { place: isAway ? place : undefined, picked, scroll: node.scrollTop };
    }

    return again;
  };

  /** Makes a file the current one again that the reader had picked. */
  const pickAgain = (index: number | undefined) => {
    if (!spot.chosen && isListed(index) && isStartSeen(index)) {
      const { scrollTop: scroll, clientHeight: viewport } = node;

      spot.chosen = { index, settling: false, scroll, viewport };
    }
  };

  return {
    start,
    arrange(next, placeNow): KeptPlace | undefined {
      spot.checkChosen();

      const lost = stillLost();
      const place = lost?.place ?? { ...placeAtTop(), kept: placeNow() };
      const wasPicked = lost ? lost.picked : spot.chosen?.index;
      const scroll = node.scrollTop;

      // A picked file that never reached the top must not pull the reader away from the one there.
      if (spot.chosen && Math.abs(scrollPosition() - topFor(spot.chosen.index)) >= 1) {
        spot.stopSettling();
      }

      const seen = pickedInView();

      list(next);

      const picked = topFor(spot.chosen?.index ?? nextListed(place));
      const again = goBackTo(place, wasPicked, picked);

      keepSeen(seen);

      if (picked > scrollPosition() + node.clientHeight) {
        spot.chosen = undefined;
      }

      if (!again) {
        pickAgain(wasPicked);
      }

      rearranged += node.scrollTop - scroll;
      draw();

      return spot.lost && again;
    },
    leftOut(): KeptReview['lost'] {
      const lost = stillLost();

      if (!lost || hasPickedOther(lost.picked)) {
        return undefined;
      }

      const { place, picked } = lost;

      return { place: place?.kept, picked, order: place?.order ?? [] };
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
